import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import chalk from "chalk";

function sanitizeForFilename(value: string): string {
	return value
		.replace(/[^A-Za-z0-9._-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-+|-+$/g, "");
}

function buildTimestamp(): string {
	return new Date().toISOString().replace(/[:.]/g, "-");
}

export function buildReviewFilePath(
	cwd: string,
	agentName: string,
	branch?: string,
): string {
	const parts = [agentName];
	if (branch) {
		parts.push(sanitizeForFilename(branch));
	}
	parts.push(buildTimestamp());

	const filename = `${parts.join("-")}.md`;
	return path.join(cwd, ".forge-dispatch", "reviews", filename);
}

export function ensureGitignored(cwd: string): void {
	try {
		if (!existsSync(path.join(cwd, ".git"))) {
			return;
		}

		const gitignorePath = path.join(cwd, ".gitignore");
		const existing = existsSync(gitignorePath)
			? readFileSync(gitignorePath, "utf8")
			: "";

		const alreadyIgnored = existing
			.split("\n")
			.some((line) => line.trim().replace(/\/$/, "") === ".forge-dispatch");

		if (alreadyIgnored) {
			return;
		}

		const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
		writeFileSync(gitignorePath, `${existing}${prefix}.forge-dispatch/\n`);
		console.log(chalk.dim("Added .forge-dispatch/ to .gitignore"));
	} catch {
		console.log(chalk.dim("Couldn't update .gitignore"));
	}
}

export function writeReviewFile(filePath: string, text: string): void {
	mkdirSync(path.dirname(filePath), { recursive: true });
	writeFileSync(filePath, text);
}

export function buildFindingsFilePath(cwd: string, agentName: string): string {
	return path.join(cwd, ".forge-dispatch", "findings", `${agentName}.json`);
}

export function resetFindingsFile(filePath: string): void {
	mkdirSync(path.dirname(filePath), { recursive: true });
	rmSync(filePath, { force: true });
}
