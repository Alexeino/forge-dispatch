import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import chalk from "chalk";
import prompts from "prompts";

const REQUIRED_AGENT_FILES = [
	path.join(".claude", "agents", "code-reviewer.md"),
	path.join(".claude", "agents", "security-reviewer.md"),
];

export class AgentDiscoveryService {
	async ensureAgentsExist(cwd: string): Promise<boolean> {
		const missing = REQUIRED_AGENT_FILES.filter(
			(relativePath) => !existsSync(path.join(cwd, relativePath)),
		);

		if (missing.length === 0) {
			return true;
		}

		console.log(
			chalk.yellow(
				"agentforge subagents were not found in this project (.claude/agents/code-reviewer.md, .claude/agents/security-reviewer.md).",
			),
		);

		const response = await prompts({
			type: "select",
			name: "action",
			message: "How would you like to proceed?",
			choices: [
				{ title: "Run 'npx @alexeino/agentforge init' now", value: "init" },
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
			const child = spawn("npx", ["@alexeino/agentforge", "init"], {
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
