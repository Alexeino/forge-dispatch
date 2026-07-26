import path from "node:path";

export interface Finding {
	path: string;
	line: number;
	startLine?: number;
	severity: string;
	body: string;
}

export interface ParseFindingsResult {
	findings: Finding[];
	warnings: string[];
}

const JSON_FENCE_RE = /```json\s*([\s\S]*?)```/g;
const MAX_FINDINGS = 40;

function isEscapingRepoRoot(relativePath: string): boolean {
	if (path.isAbsolute(relativePath)) {
		return true;
	}
	const normalized = path.normalize(relativePath);
	return normalized === ".." || normalized.startsWith(`..${path.sep}`);
}

function extractRawFindings(resultText: string): unknown[] | undefined {
	const matches = [...resultText.matchAll(JSON_FENCE_RE)];
	if (matches.length === 0) {
		return undefined;
	}

	const lastMatch = matches[matches.length - 1];
	if (!lastMatch) {
		return undefined;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(lastMatch[1] ?? "");
	} catch {
		return undefined;
	}

	if (Array.isArray(parsed)) {
		return parsed;
	}
	if (
		parsed &&
		typeof parsed === "object" &&
		Array.isArray((parsed as { findings?: unknown }).findings)
	) {
		return (parsed as { findings: unknown[] }).findings;
	}
	return undefined;
}

export function parseFindings(resultText: string): ParseFindingsResult {
	const warnings: string[] = [];
	const raw = extractRawFindings(resultText);
	if (!raw) {
		return { findings: [], warnings };
	}

	const seen = new Set<string>();
	const findings: Finding[] = [];

	for (const entry of raw) {
		if (!entry || typeof entry !== "object") {
			warnings.push("dropped a finding: not an object");
			continue;
		}

		const candidate = entry as Record<string, unknown>;
		const candidatePath = candidate.path;
		const line = candidate.line;
		const body = candidate.body;

		if (typeof candidatePath !== "string" || candidatePath.trim() === "") {
			warnings.push("dropped a finding: missing/invalid path");
			continue;
		}
		if (isEscapingRepoRoot(candidatePath)) {
			warnings.push(
				`dropped a finding: path escapes repo root (${candidatePath})`,
			);
			continue;
		}
		if (typeof line !== "number" || !Number.isInteger(line) || line <= 0) {
			warnings.push(`dropped a finding: invalid line for ${candidatePath}`);
			continue;
		}
		if (typeof body !== "string" || body.trim() === "") {
			warnings.push(
				`dropped a finding: missing/invalid body for ${candidatePath}`,
			);
			continue;
		}

		const severity =
			typeof candidate.severity === "string" && candidate.severity.trim() !== ""
				? candidate.severity
				: "unspecified";

		let startLine: number | undefined;
		if (
			typeof candidate.start_line === "number" &&
			Number.isInteger(candidate.start_line) &&
			candidate.start_line > 0 &&
			candidate.start_line < line
		) {
			startLine = candidate.start_line;
		}

		const dedupeKey = `${candidatePath}:${line}:${body}`;
		if (seen.has(dedupeKey)) {
			continue;
		}
		seen.add(dedupeKey);

		findings.push({ path: candidatePath, line, startLine, severity, body });
	}

	if (findings.length > MAX_FINDINGS) {
		warnings.push(
			`truncated ${findings.length - MAX_FINDINGS} finding(s) beyond the ${MAX_FINDINGS} limit`,
		);
		findings.length = MAX_FINDINGS;
	}

	return { findings, warnings };
}
