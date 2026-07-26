export function buildAgentPromptText(
	agentName: string,
	instruction: string,
): string {
	return `Use the ${agentName} subagent to ${instruction}`;
}
