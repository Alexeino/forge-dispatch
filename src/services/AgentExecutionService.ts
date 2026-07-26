import { spawn } from "node:child_process";
import { buildAgentPromptText } from "../lib/agentPrompt.js";

export interface AgentExecutionRequest {
	agentName: string;
	instruction: string;
	cwd: string;
	allowWrite?: boolean;
}

export type AgentExecutionResult =
	| {
			ok: true;
			resultText: string;
			sessionId?: string;
			totalCostUsd?: number;
	  }
	| {
			ok: false;
			reason:
				| "binary-not-found"
				| "spawn-error"
				| "nonzero-exit"
				| "bad-output";
			message: string;
			exitCode: number | null;
			stderr: string;
	  };

interface ClaudeJsonResult {
	is_error?: boolean;
	result?: unknown;
	session_id?: unknown;
	total_cost_usd?: unknown;
}

export class AgentExecutionService {
	async run(request: AgentExecutionRequest): Promise<AgentExecutionResult> {
		const promptText = buildAgentPromptText(
			request.agentName,
			request.instruction,
		);

		const args = [
			"-p",
			promptText,
			"--output-format",
			"json",
			"--permission-mode",
			"dontAsk",
		];
		if (request.allowWrite) {
			// Scoped Write(<pattern>) rules aren't honored under --permission-mode
			// dontAsk (neither via settings.json nor --allowedTools), only a bare
			// unscoped "Write" grant works. Bash stays restricted to whatever the
			// project's settings.json allows either way.
			args.push("--allowedTools", "Write");
		}

		return new Promise((resolve) => {
			const child = spawn("claude", args, {
				cwd: request.cwd,
				stdio: ["ignore", "pipe", "pipe"],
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
				if (err.code === "ENOENT") {
					resolve({
						ok: false,
						reason: "binary-not-found",
						message:
							"`claude` CLI not found on PATH. Install it with `npm install -g @anthropic-ai/claude-code`, then confirm `claude --version` works before retrying.",
						exitCode: null,
						stderr: "",
					});
					return;
				}

				resolve({
					ok: false,
					reason: "spawn-error",
					message: err.message,
					exitCode: null,
					stderr,
				});
			});

			child.on("exit", (code) => {
				let parsed: ClaudeJsonResult | undefined;
				try {
					parsed = JSON.parse(stdout);
				} catch {
					parsed = undefined;
				}

				if (!parsed || typeof parsed.result !== "string") {
					resolve({
						ok: false,
						reason: "bad-output",
						message: `claude CLI produced no parseable result.\n${stdout.slice(0, 500)}`,
						exitCode: code,
						stderr,
					});
					return;
				}

				if (code !== 0 || parsed.is_error) {
					resolve({
						ok: false,
						reason: "nonzero-exit",
						message: parsed.result,
						exitCode: code,
						stderr,
					});
					return;
				}

				resolve({
					ok: true,
					resultText: parsed.result,
					sessionId:
						typeof parsed.session_id === "string"
							? parsed.session_id
							: undefined,
					totalCostUsd:
						typeof parsed.total_cost_usd === "number"
							? parsed.total_cost_usd
							: undefined,
				});
			});
		});
	}
}
