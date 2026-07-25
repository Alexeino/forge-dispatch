import chalk from "chalk";
import type { Command } from "commander";
import { AgentDiscoveryService } from "../services/AgentDiscoveryService.js";
import { AgentLauncherService } from "../services/AgentLauncherService.js";

const CODE_REVIEWER_INSTRUCTION =
	"review the current project for code quality, correctness, and maintainability issues";
const SECURITY_REVIEWER_INSTRUCTION =
	"review the current project for security vulnerabilities and threat exposure";

export function registerDispatchCommands(program: Command): void {
	program
		.command("review")
		.description(
			"Open a Claude Code tab pre-filled to run the code-reviewer subagent",
		)
		.action(async () => {
			const discovery = new AgentDiscoveryService();
			const ok = await discovery.ensureAgentsExist(process.cwd());
			if (!ok) {
				return;
			}

			const launcher = new AgentLauncherService();
			await launcher.launch({
				agentName: "code-reviewer",
				instruction: CODE_REVIEWER_INSTRUCTION,
			});

			console.log(chalk.green("✓ Opened code-reviewer in Claude Code."));
		});

	program
		.command("secure")
		.description(
			"Open a Claude Code tab pre-filled to run the security-reviewer subagent",
		)
		.action(async () => {
			const discovery = new AgentDiscoveryService();
			const ok = await discovery.ensureAgentsExist(process.cwd());
			if (!ok) {
				return;
			}

			const launcher = new AgentLauncherService();
			await launcher.launch({
				agentName: "security-reviewer",
				instruction: SECURITY_REVIEWER_INSTRUCTION,
			});

			console.log(chalk.green("✓ Opened security-reviewer in Claude Code."));
		});

	program
		.command("pr")
		.description(
			"Open Claude Code tabs for both the code-reviewer and security-reviewer subagents",
		)
		.action(async () => {
			const discovery = new AgentDiscoveryService();
			const ok = await discovery.ensureAgentsExist(process.cwd());
			if (!ok) {
				return;
			}

			const launcher = new AgentLauncherService();
			await launcher.launchMany([
				{
					agentName: "code-reviewer",
					instruction: CODE_REVIEWER_INSTRUCTION,
				},
				{
					agentName: "security-reviewer",
					instruction: SECURITY_REVIEWER_INSTRUCTION,
				},
			]);

			console.log(
				chalk.green(
					"✓ Opened code-reviewer and security-reviewer in Claude Code.",
				),
			);
		});
}
