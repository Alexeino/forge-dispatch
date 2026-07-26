import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import type { Finding } from "../lib/findings.js";

interface CommandResult {
	ok: boolean;
	exitCode: number | null;
	stdout: string;
	stderr: string;
}

interface ExistingComment {
	id: number;
	body: string;
}

function runCommand(
	cmd: string,
	args: string[],
	options: { cwd: string },
	stdinInput?: string,
): Promise<CommandResult> {
	return new Promise((resolve) => {
		const child = spawn(cmd, args, {
			cwd: options.cwd,
			stdio: ["pipe", "pipe", "pipe"],
		});

		let stdout = "";
		let stderr = "";

		child.stdout.on("data", (chunk) => {
			stdout += chunk;
		});
		child.stderr.on("data", (chunk) => {
			stderr += chunk;
		});

		child.on("error", (err: NodeJS.ErrnoException) => {
			resolve({
				ok: false,
				exitCode: null,
				stdout: "",
				stderr:
					err.code === "ENOENT" ? `\`${cmd}\` not found on PATH.` : err.message,
			});
		});

		child.on("exit", (code) => {
			resolve({ ok: code === 0, exitCode: code, stdout, stderr });
		});

		child.stdin.end(stdinInput ?? "");
	});
}

function commentMarker(kind: "general" | "finding", key: string): string {
	if (kind === "general") {
		return `<!-- forge-dispatch:general:${key} -->`;
	}
	return `<!-- forge-dispatch:finding:${createHash("sha1").update(key).digest("hex")} -->`;
}

export class GitHubService {
	async checkAuth(cwd: string): Promise<{ ok: boolean; message: string }> {
		const result = await runCommand("gh", ["auth", "status"], { cwd });
		return { ok: result.ok, message: result.stderr || result.stdout };
	}

	async getCurrentBranch(
		cwd: string,
	): Promise<{ ok: true; branch: string } | { ok: false; message: string }> {
		const result = await runCommand(
			"git",
			["rev-parse", "--abbrev-ref", "HEAD"],
			{ cwd },
		);
		if (!result.ok) {
			return { ok: false, message: result.stderr || "git rev-parse failed" };
		}
		return { ok: true, branch: result.stdout.trim() };
	}

	async push(cwd: string): Promise<{ ok: boolean; message: string }> {
		const result = await runCommand("git", ["push", "-u", "origin", "HEAD"], {
			cwd,
		});
		return { ok: result.ok, message: result.stderr || result.stdout };
	}

	async getRepoNameWithOwner(
		cwd: string,
	): Promise<{ ok: true; value: string } | { ok: false; message: string }> {
		const result = await runCommand(
			"gh",
			["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"],
			{ cwd },
		);
		if (!result.ok) {
			return { ok: false, message: result.stderr || "gh repo view failed" };
		}
		return { ok: true, value: result.stdout.trim() };
	}

	async findOrCreatePr(
		cwd: string,
		branch: string,
		base: string,
	): Promise<
		| {
				ok: true;
				number: number;
				url: string;
				headRefOid: string;
				created: boolean;
		  }
		| { ok: false; message: string }
	> {
		const listArgs = [
			"pr",
			"list",
			"--head",
			branch,
			"--state",
			"open",
			"--json",
			"number,url,headRefOid",
			"--limit",
			"1",
		];

		const existing = await runCommand("gh", listArgs, { cwd });
		if (!existing.ok) {
			return { ok: false, message: existing.stderr || "gh pr list failed" };
		}

		let entries: Array<{ number: number; url: string; headRefOid: string }>;
		try {
			entries = JSON.parse(existing.stdout);
		} catch {
			return { ok: false, message: "gh pr list returned unparseable output" };
		}

		if (entries.length > 0) {
			const pr = entries[0];
			if (!pr) {
				return { ok: false, message: "gh pr list returned an empty entry" };
			}
			return { ok: true, ...pr, created: false };
		}

		const createResult = await runCommand(
			"gh",
			["pr", "create", "--fill", "--base", base, "--head", branch],
			{ cwd },
		);
		if (!createResult.ok) {
			return {
				ok: false,
				message: createResult.stderr || "gh pr create failed",
			};
		}

		const afterCreate = await runCommand("gh", listArgs, { cwd });
		if (!afterCreate.ok) {
			return {
				ok: false,
				message: afterCreate.stderr || "gh pr list failed after creation",
			};
		}

		let createdEntries: Array<{
			number: number;
			url: string;
			headRefOid: string;
		}>;
		try {
			createdEntries = JSON.parse(afterCreate.stdout);
		} catch {
			return {
				ok: false,
				message: "gh pr list returned unparseable output after creation",
			};
		}

		const pr = createdEntries[0];
		if (!pr) {
			return {
				ok: false,
				message: "PR was created but could not be found afterward",
			};
		}
		return { ok: true, ...pr, created: true };
	}

	private async listComments(
		cwd: string,
		endpoint: string,
	): Promise<ExistingComment[]> {
		const result = await runCommand("gh", ["api", endpoint, "--paginate"], {
			cwd,
		});
		if (!result.ok) {
			return [];
		}
		try {
			const parsed = JSON.parse(result.stdout);
			if (!Array.isArray(parsed)) {
				return [];
			}
			return parsed
				.filter(
					(entry): entry is ExistingComment =>
						typeof entry?.id === "number" && typeof entry?.body === "string",
				)
				.map((entry) => ({ id: entry.id, body: entry.body }));
		} catch {
			return [];
		}
	}

	async upsertGeneralComment(
		cwd: string,
		owner: string,
		repo: string,
		prNumber: number,
		markerKey: string,
		body: string,
	): Promise<{ ok: boolean; message: string }> {
		const marker = commentMarker("general", markerKey);
		const fullBody = `${body}\n\n${marker}`;
		const endpoint = `/repos/${owner}/${repo}/issues/${prNumber}/comments`;

		const existing = await this.listComments(cwd, endpoint);
		const match = existing.find((comment) => comment.body.includes(marker));

		if (match) {
			const result = await runCommand(
				"gh",
				[
					"api",
					"--method",
					"PATCH",
					`/repos/${owner}/${repo}/issues/comments/${match.id}`,
					"-F",
					"body=@-",
				],
				{ cwd },
				fullBody,
			);
			return { ok: result.ok, message: result.stderr };
		}

		const result = await runCommand(
			"gh",
			["api", "--method", "POST", endpoint, "-F", "body=@-"],
			{ cwd },
			fullBody,
		);
		return { ok: result.ok, message: result.stderr };
	}

	async hasFindingMarker(
		cwd: string,
		owner: string,
		repo: string,
		prNumber: number,
		markerKey: string,
	): Promise<boolean> {
		const marker = commentMarker("finding", markerKey);
		const existing = await this.listComments(
			cwd,
			`/repos/${owner}/${repo}/pulls/${prNumber}/comments`,
		);
		return existing.some((comment) => comment.body.includes(marker));
	}

	async postInlineComment(
		cwd: string,
		owner: string,
		repo: string,
		prNumber: number,
		commitId: string,
		finding: Finding,
	): Promise<{ ok: boolean; message: string }> {
		const markerKey = `${finding.path}:${finding.line}:${finding.body}`;
		const marker = commentMarker("finding", markerKey);
		const fullBody = `${finding.body}\n\n${marker}`;

		const args = [
			"api",
			"--method",
			"POST",
			`/repos/${owner}/${repo}/pulls/${prNumber}/comments`,
			"-F",
			"body=@-",
			"-f",
			`commit_id=${commitId}`,
			"-f",
			`path=${finding.path}`,
			"-F",
			`line=${finding.line}`,
			"-f",
			"side=RIGHT",
		];

		if (finding.startLine !== undefined) {
			args.push(
				"-F",
				`start_line=${finding.startLine}`,
				"-f",
				"start_side=RIGHT",
			);
		}

		const result = await runCommand("gh", args, { cwd }, fullBody);
		return { ok: result.ok, message: result.stderr };
	}

	async postFallbackComment(
		cwd: string,
		owner: string,
		repo: string,
		prNumber: number,
		finding: Finding,
	): Promise<{ ok: boolean; message: string }> {
		const markerKey = `${finding.path}:${finding.line}:${finding.body}`;
		return this.upsertGeneralComment(
			cwd,
			owner,
			repo,
			prNumber,
			`fallback:${markerKey}`,
			`**${finding.path}:${finding.line}** (${finding.severity})\n\n${finding.body}`,
		);
	}
}
