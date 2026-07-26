import type { Finding } from "./findings.js";

const REVIEWER_LABELS: Record<string, string> = {
	"branch-code-reviewer": "Code Reviewer",
	"code-reviewer": "Code Reviewer",
	"branch-security-reviewer": "Security Analyst",
	"security-reviewer": "Security Analyst",
};

function reviewerLabel(agentName: string): string {
	return (
		REVIEWER_LABELS[agentName] ??
		agentName
			.split("-")
			.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
			.join(" ")
	);
}

function severityLabel(severity: string): string {
	return severity.charAt(0).toUpperCase() + severity.slice(1);
}

export function formatFindingComment(
	agentName: string,
	finding: Finding,
): string {
	const header = `**Severity:** ${severityLabel(finding.severity)} · **Reviewer:** ${reviewerLabel(agentName)}`;
	const heading = finding.title ? `\n\n### ${finding.title}` : "";
	return `${header}${heading}\n\n${finding.body}`;
}
