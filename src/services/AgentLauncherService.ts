import { exec } from "node:child_process";
import os from "node:os";

export interface AgentPrompt {
	agentName: string;
	instruction: string;
}

export class AgentLauncherService {
	private buildPromptText(prompt: AgentPrompt): string {
		return `Use the ${prompt.agentName} subagent to ${prompt.instruction}`;
	}

	private openUri(uri: string): Promise<void> {
		return new Promise((resolve, reject) => {
			const platform = os.platform();
			const command =
				platform === "darwin"
					? `open "${uri}"`
					: platform === "win32"
						? `start "" "${uri}"`
						: `xdg-open "${uri}"`;

			exec(command, (error) => {
				if (error) {
					reject(error);
					return;
				}
				resolve();
			});
		});
	}

	async launch(prompt: AgentPrompt): Promise<void> {
		const text = this.buildPromptText(prompt);
		const uri = `vscode://anthropic.claude-code/open?prompt=${encodeURIComponent(text)}`;
		await this.openUri(uri);
	}

	async launchMany(prompts: AgentPrompt[], delayMs = 800): Promise<void> {
		for (let i = 0; i < prompts.length; i++) {
			await this.launch(prompts[i]);
			if (i < prompts.length - 1) {
				await new Promise((resolve) => setTimeout(resolve, delayMs));
			}
		}
	}
}
