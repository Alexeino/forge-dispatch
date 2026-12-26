import { existsSync } from "node:fs";
import chalk from "chalk";
import type { Command } from "commander";
import prompts from "prompts";
import { formatFindingComment } from "../lib/findingFormat.js";
import {
	type ParseFindingsResult,
	loadFindingsFromFile,
} from "../lib/findings.js";
import {
	buildFindingsFilePath,
	buildReviewFilePath,
	ensureGitignored,
	resetFindingsFile,
	writeReviewFile,
} from "../lib/reviewOutput.js";
import {
	AGENT_FILES,
	AgentDiscoveryService,
} from "../services/AgentDiscoveryService.js";
import {
	type AgentExecutionResult,
	AgentExecutionService,
} from "../services/AgentExecutionService.js";
import { AgentLauncherService } from "../services/AgentLauncherService.js";
import { GitHubService } from "../services/GitHubService.js";

const CODE_REVIEWER_INSTRUCTION =
	"review the current project for code quality, correctness, and maintainability issues";
const SECURITY_REVIEWER_INSTRUCTION =
	"review the current project for security vulnerabilities and threat exposure";

interface ReviewOptions {
	branch?: string;
	base: string;
	interactive?: boolean;
}

interface PrOptions {
	base: string;
	interactive?: boolean;
}

function codeReviewInstruction(
	branch: string | undefined,
	base: string,
): string {
	if (!branch) {
		return CODE_REVIEWER_INSTRUCTION;
	}
	return `review ${branch} changes against ${base} for code quality, correctness, and maintainability issues`;
}

function securityReviewInstruction(
	branch: string | undefined,
	base: string,
): string {
	if (!branch) {
		return SECURITY_REVIEWER_INSTRUCTION;
	}
	return `review ${branch} changes against ${base} for security vulnerabilities and threat exposure`;
}

function addBranchOptions(command: Command): Command {
	return command
		.option(
			"-b, --branch <name>",
			"review a specific branch's changes instead of the whole project",
		)
		.option(
			"--base <name>",
			"base branch to diff against when --branch is used",
			"main",
		);
}

function addInteractiveOption(command: Command): Command {
	return command.option(
		"--interactive",
		"open a Claude Code chat tab instead of running headlessly",
	);
}

const FINDINGS_SCHEMA =
	'{"findings":[{"path":"relative/file/path","line":42,"start_line":null,"severity":"high|medium|low|nit","body":"explanation and suggested fix"}]}';

function withFindingsFileInstruction(
	instruction: string,
	findingsPath: string,
): string {
	return `${instruction}. After completing your review, use the Write tool to save your findings as JSON to exactly this path: ${findingsPath}

The JSON must match this exact schema:
${FINDINGS_SCHEMA}

- "path" is relative to the repo root.
- "line" is a line number on the new side of the diff, inside a diff hunk.
- "start_line" is null or less than "line".
- "severity" is exactly one of the listed values.
- If there are no findings, write {"findings":[]}.

When delegating to the subagent, pass it the output path, this schema and these rules verbatim. Do not rename, add or remove fields.`;
}

/**
 * Prints any warnings from loading a findings file. When there is nothing to
 * post inline, returns the reason why.
 */
export function reportFindingsStatus(
	agentName: string,
	findingsPath: string,
	{ findings, warnings }: ParseFindingsResult,
): string | undefined {
	if (findings.length === 0 && warnings.length > 0) {
		console.log(
			chalk.yellow.bold(
				`⚠ ${agentName}: findings were written but none were usable, so no inline comments will be posted:`,
			),
		);
		for (const warning of warnings) {
			console.log(chalk.yellow(`  - ${warning}`));
		}
		return "findings file was unusable";
	}

	for (const warning of warnings) {
		console.log(chalk.dim(`  ${agentName}: ${warning}`));
	}
	if (findings.length > 0) {
		return undefined;
	}
	return existsSync(findingsPath)
		? "reviewer reported no findings"
		: "no findings file was written";
}

async function runAgentHeadless(
	agentName: string,
	instruction: string,
	cwd: string,
	branch: string | undefined,
	allowWrite = false,
): Promise<AgentExecutionResult> {
	console.log(
		chalk.dim(
			`Running ${agentName} via the claude CLI (this may take a while)...`,
		),
	);

	const execution = new AgentExecutionService();
	const result = await execution.run({
		agentName,
		instruction,
		cwd,
		allowWrite,
	});

	if (!result.ok) {
		console.log(chalk.red(`✗ ${agentName} failed: ${result.message}`));
		if (result.stderr) {
			console.log(chalk.red(result.stderr));
		}
		return result;
	}

	ensureGitignored(cwd);
	const filePath = buildReviewFilePath(cwd, agentName, branch);
	writeReviewFile(filePath, result.resultText);

	const costNote =
		result.totalCostUsd !== undefined
			? ` (cost: $${result.totalCostUsd.toFixed(4)})`
			: "";
	console.log(chalk.green(`✓ Findings written to ${filePath}${costNote}`));

	return result;
}

export function registerDispatchCommands(program: Command): void {
	addInteractiveOption(
		addBranchOptions(
			program
				.command("review")
				.description(
					"Run the code-reviewer subagent headlessly via the claude CLI and save findings to a markdown file",
				),
		),
	).action(async (options: ReviewOptions) => {
		const agentName = options.branch ? "branch-code-reviewer" : "code-reviewer";
		const requiredFile = options.branch
			? AGENT_FILES.branchCodeReviewer
			: AGENT_FILES.codeReviewer;
		const instruction = codeReviewInstruction(options.branch, options.base);
		const cwd = process.cwd();

		const discovery = new AgentDiscoveryService();
		const ok = await discovery.ensureAgentsExist(cwd, [requiredFile]);
		if (!ok) {
			return;
		}

		if (options.interactive) {
			const launcher = new AgentLauncherService();
			await launcher.launch({ agentName, instruction });
			console.log(chalk.green(`✓ Opened ${agentName} in Claude Code.`));
			return;
		}

		const result = await runAgentHeadless(
			agentName,
			instruction,
			cwd,
			options.branch,
		);
		if (!result.ok) {
			process.exitCode = 1;
		}
	});

	addInteractiveOption(
		addBranchOptions(
			program
				.command("secure")
				.description(
					"Run the security-reviewer subagent headlessly via the claude CLI and save findings to a markdown file",
				),
		),
	).action(async (options: ReviewOptions) => {
		const agentName = options.branch
			? "branch-security-reviewer"
			: "security-reviewer";
		const requiredFile = options.branch
			? AGENT_FILES.branchSecurityReviewer
			: AGENT_FILES.securityReviewer;
		const instruction = securityReviewInstruction(options.branch, options.base);
		const cwd = process.cwd();

		const discovery = new AgentDiscoveryService();
		const ok = await discovery.ensureAgentsExist(cwd, [requiredFile]);
		if (!ok) {
			return;
		}

		if (options.interactive) {
			const launcher = new AgentLauncherService();
			await launcher.launch({ agentName, instruction });
			console.log(chalk.green(`✓ Opened ${agentName} in Claude Code.`));
			return;
		}

		const result = await runAgentHeadless(
			agentName,
			instruction,
			cwd,
			options.branch,
		);
		if (!result.ok) {
			process.exitCode = 1;
		}
	});

	addInteractiveOption(
		program
			.command("pr")
			.description(
				"Push the current branch, create/update a PR, and post code-reviewer + security-reviewer findings as GitHub comments",
			)
			.option(
				"--base <name>",
				"base branch to diff against and open the PR against",
				"main",
			),
	).action(async (options: PrOptions) => {
		const cwd = process.cwd();
		const requiredFiles = [
			AGENT_FILES.branchCodeReviewer,
			AGENT_FILES.branchSecurityReviewer,
		];

		const discovery = new AgentDiscoveryService();
		const filesOk = await discovery.ensureAgentsExist(cwd, requiredFiles);
		if (!filesOk) {
			return;
		}

		const github = new GitHubService();

		const branchResult = await github.getCurrentBranch(cwd);
		if (!branchResult.ok) {
			console.log(
				chalk.red(
					`✗ Could not determine the current branch: ${branchResult.message}`,
				),
			);
			process.exitCode = 1;
			return;
		}
		const branch = branchResult.branch;

		if (branch === "HEAD") {
			console.log(
				chalk.red(
					"✗ You're in a detached HEAD state. Check out a branch first.",
				),
			);
			process.exitCode = 1;
			return;
		}
		if (branch === options.base) {
			console.log(
				chalk.red(
					`✗ Currently on '${branch}', same as --base. Check out a feature branch first.`,
				),
			);
			process.exitCode = 1;
			return;
		}

		const branchInstruction = codeReviewInstruction(branch, options.base);
		const securityInstruction = securityReviewInstruction(branch, options.base);

		if (options.interactive) {
			const launcher = new AgentLauncherService();
			await launcher.launchMany([
				{ agentName: "branch-code-reviewer", instruction: branchInstruction },
				{
					agentName: "branch-security-reviewer",
					instruction: securityInstruction,
				},
			]);
			console.log(
				chalk.green(
					"✓ Opened branch-code-reviewer and branch-security-reviewer in Claude Code.",
				),
			);
			return;
		}

		const authResult = await github.checkAuth(cwd);
		if (!authResult.ok) {
			if (!authResult.installed) {
				console.log(
					chalk.red(
						"✗ `gh` CLI not found on PATH. Install it from https://cli.github.com, then re-run `fd pr`.",
					),
				);
			} else {
				console.log(
					chalk.red(
						"✗ gh CLI is not authenticated. Run `gh auth login`, then re-run `fd pr`.",
					),
				);
			}
			process.exitCode = 1;
			return;
		}

		const response = await prompts({
			type: "confirm",
			name: "proceed",
			message: `This will push '${branch}' to origin and create/update a PR against '${options.base}'. Continue?`,
			initial: false,
		});
		if (!response.proceed) {
			console.log(chalk.dim("Aborted."));
			return;
		}

		console.log(chalk.dim(`Pushing ${branch}...`));
		const pushResult = await github.push(cwd);
		if (!pushResult.ok) {
			console.log(chalk.red(`✗ Push failed: ${pushResult.message}`));
			process.exitCode = 1;
			return;
		}

		const pr = await github.findOrCreatePr(cwd, branch, options.base);
		if (!pr.ok) {
			console.log(
				chalk.red(`✗ Branch pushed, but PR creation failed: ${pr.message}`),
			);
			console.log(
				chalk.dim("You can run `gh pr create` manually, or re-run `fd pr`."),
			);
			process.exitCode = 1;
			return;
		}

		console.log(chalk.green(`✓ PR #${pr.number}: ${pr.url}`));

		const repoResult = await github.getRepoNameWithOwner(cwd);
		if (!repoResult.ok) {
			console.log(
				chalk.red(
					`✗ Could not determine repo owner/name: ${repoResult.message}`,
				),
			);
			process.exitCode = 1;
			return;
		}
		const [owner, repo] = repoResult.value.split("/");
		if (!owner || !repo) {
			console.log(chalk.red(`✗ Unexpected repo format: ${repoResult.value}`));
			process.exitCode = 1;
			return;
		}

		let hadFailure = false;

		const jobs: Array<{
			agentName: string;
			instruction: string;
			findingsPath: string;
		}> = [
			{
				agentName: "branch-code-reviewer",
				instruction: branchInstruction,
				findingsPath: buildFindingsFilePath(cwd, "branch-code-reviewer"),
			},
			{
				agentName: "branch-security-reviewer",
				instruction: securityInstruction,
				findingsPath: buildFindingsFilePath(cwd, "branch-security-reviewer"),
			},
		];

		for (const job of jobs) {
			resetFindingsFile(job.findingsPath);

			const result = await runAgentHeadless(
				job.agentName,
				withFindingsFileInstruction(job.instruction, job.findingsPath),
				cwd,
				branch,
				true,
			);
			if (!result.ok) {
				hadFailure = true;
				continue;
			}

			const parsed = loadFindingsFromFile(job.findingsPath);
			const { findings } = parsed;
			const noFindingsReason = reportFindingsStatus(
				job.agentName,
				job.findingsPath,
				parsed,
			);

			if (findings.length === 0) {
				const commentResult = await github.upsertGeneralComment(
					cwd,
					owner,
					repo,
					pr.number,
					job.agentName,
					`**${job.agentName}**\n\n${result.resultText}`,
				);
				if (commentResult.ok) {
					console.log(
						chalk.green(
							`✓ ${job.agentName}: posted the review as a general PR comment (${noFindingsReason}).`,
						),
					);
				} else {
					hadFailure = true;
					console.log(
						chalk.red(
							`✗ ${job.agentName}: failed to post comment: ${commentResult.message}`,
						),
					);
				}
				continue;
			}

			let posted = 0;
			let skipped = 0;
			let fellBack = 0;
			for (const finding of findings) {
				const markerKey = `${job.agentName}:${finding.path}:${finding.line}:${pr.headRefOid}`;
				const alreadyPosted = await github.hasFindingMarker(
					cwd,
					owner,
					repo,
					pr.number,
					markerKey,
				);
				if (alreadyPosted) {
					skipped++;
					continue;
				}

				const commentBody = formatFindingComment(job.agentName, finding);

				const inlineResult = await github.postInlineComment(
					cwd,
					owner,
					repo,
					pr.number,
					pr.headRefOid,
					finding,
					commentBody,
					markerKey,
				);
				if (inlineResult.ok) {
					posted++;
					continue;
				}

				const fallbackResult = await github.postFallbackComment(
					cwd,
					owner,
					repo,
					pr.number,
					finding,
					commentBody,
					markerKey,
				);
				if (fallbackResult.ok) {
					fellBack++;
				} else {
					hadFailure = true;
					console.log(
						chalk.red(
							`✗ ${job.agentName}: failed to post finding for ${finding.path}:${finding.line}`,
						),
					);
				}
			}

			console.log(
				chalk.green(
					`✓ ${job.agentName}: posted ${posted} inline comment(s)${
						fellBack ? `, ${fellBack} as fallback general comments` : ""
					}${skipped ? `, ${skipped} already posted` : ""}.`,
				),
			);
		}

		console.log(chalk.dim(`\nPR: ${pr.url}`));

		if (hadFailure) {
			process.exitCode = 1;
		}
	});
}
