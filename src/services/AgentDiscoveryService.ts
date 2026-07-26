import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import chalk from "chalk";
import prompts from "prompts";

export const AGENT_FILES = {
	codeReviewer: path.join(".claude", "agents", "code-reviewer.md"),
	securityReviewer: path.join(".claude", "agents", "security-reviewer.md"),
	branchCodeReviewer: path.join(".claude", "agents", "branch-code-reviewer.md"),
	branchSecurityReviewer: path.join(
		".claude",
		"agents",
		"branch-security-reviewer.md",
	),
};

export class AgentDiscoveryService {
	async ensureAgentsExist(
		cwd: string,
		requiredFiles: string[],
	): Promise<boolean> {
		const missing = requiredFiles.filter(
			(relativePath) => !existsSync(path.join(cwd, relativePath)),
		);

		if (missing.length === 0) {
			return true;
		}

		console.log(
			chalk.yellow(
				`agentforge subagents were not found in this project (${missing.join(", ")}). Run 'npx @alexeino/agentforge@latest init' (agentforge >= 1.0.2) to scaffold them.`,
			),
		);

		const response = await prompts({
			type: "select",
			name: "action",
			message: "How would you like to proceed?",
			choices: [
				{
					title: "Run 'npx @alexeino/agentforge@latest init' now",
					value: "init",
				},
				{ title: "Cancel", value: "cancel" },
			],
		});

		if (response.action !== "init") {
			return false;
		}

		return this.runAgentforgeInit(cwd);
	}

	private runAgentforgeInit(cwd: string): Promise<boolean> {
		return new Promise((resolve) => {
			const child = spawn("npx", ["@alexeino/agentforge@latest", "init"], {
				cwd,
				stdio: "inherit",
				shell: true,
			});

			child.on("exit", (code) => {
				resolve(code === 0);
			});

			child.on("error", () => {
				resolve(false);
			});
		});
	}
}
