import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Finding {
	path: string;
	line: number;
	startLine?: number;
	severity: string;
	title?: string;
	body: string;
}

export interface ParseFindingsResult {
	findings: Finding[];
	warnings: string[];
}

const MAX_FINDINGS = 40;

function isEscapingRepoRoot(relativePath: string): boolean {
	if (path.isAbsolute(relativePath)) {
		return true;
	}
	const normalized = path.normalize(relativePath);
	return normalized === ".." || normalized.startsWith(`..${path.sep}`);
}

function extractRawFindings(parsed: unknown): unknown[] | undefined {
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

function extractTitle(candidate: Record<string, unknown>): string | undefined {
	return typeof candidate.title === "string" && candidate.title.trim() !== ""
		? candidate.title
		: undefined;
}

function firstNonBlank(
	candidate: Record<string, unknown>,
	keys: string[],
): string | undefined {
	for (const key of keys) {
		const value = candidate[key];
		if (typeof value === "string" && value.trim() !== "") {
			return value;
		}
	}
	return undefined;
}

function extractBody(candidate: Record<string, unknown>): string | undefined {
	const body = firstNonBlank(candidate, ["body", "message", "description"]);
	if (body) {
		return body;
	}

	// Reviewers sometimes split the explanation across several fields instead
	// of writing a single body — stitch those back together.
	const summary = firstNonBlank(candidate, ["summary"]);
	const scenario = firstNonBlank(candidate, ["failure_scenario"]);
	const suggestion = firstNonBlank(candidate, ["suggestion", "recommendation"]);
	const parts: string[] = [];
	if (summary) {
		parts.push(summary);
	}
	if (scenario) {
		parts.push(`**Failure scenario:** ${scenario}`);
	}
	if (suggestion) {
		parts.push(`**Suggestion:** ${suggestion}`);
	}
	if (parts.length > 0) {
		return parts.join("\n\n");
	}

	// Nothing else to show — fall back to the title itself so a finding with
	// only a title isn't dropped for lacking a body.
	return extractTitle(candidate);
}

function validateFindings(raw: unknown[]): ParseFindingsResult {
	const warnings: string[] = [];
	const seen = new Set<string>();
	const findings: Finding[] = [];

	for (const entry of raw) {
		if (!entry || typeof entry !== "object") {
			warnings.push("dropped a finding: not an object");
			continue;
		}

		const candidate = entry as Record<string, unknown>;
		const candidatePath =
			typeof candidate.path === "string" ? candidate.path : candidate.file;
		const line = candidate.line;
		const body = extractBody(candidate);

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
		if (!body) {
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

		const title = extractTitle(candidate);
		// Only keep title as a separate heading if it's not identical to what
		// extractBody fell back to using as the body itself.
		const distinctTitle = title && title !== body ? title : undefined;

		findings.push({
			path: candidatePath,
			line,
			startLine,
			severity,
			title: distinctTitle,
			body,
		});
	}

	if (findings.length > MAX_FINDINGS) {
		warnings.push(
			`truncated ${findings.length - MAX_FINDINGS} finding(s) beyond the ${MAX_FINDINGS} limit`,
		);
		findings.length = MAX_FINDINGS;
	}

	return { findings, warnings };
}

export function loadFindingsFromFile(filePath: string): ParseFindingsResult {
	if (!existsSync(filePath)) {
		return { findings: [], warnings: [] };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(filePath, "utf8"));
	} catch {
		return {
			findings: [],
			warnings: [`findings file at ${filePath} was not valid JSON`],
		};
	}

	const raw = extractRawFindings(parsed);
	if (!raw) {
		return {
			findings: [],
			warnings: [
				`findings file at ${filePath} did not contain a findings array`,
			],
		};
	}

	return validateFindings(raw);
}
