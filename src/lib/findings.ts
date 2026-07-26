import { existsSync, readFileSync } from "node:fs";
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

function extractBody(candidate: Record<string, unknown>): unknown {
	if (typeof candidate.body === "string") {
		return candidate.body;
	}
	if (typeof candidate.message === "string") {
		return candidate.message;
	}
	const title = typeof candidate.title === "string" ? candidate.title : "";
	const description =
		typeof candidate.description === "string" ? candidate.description : "";
	if (title && description) {
		return `**${title}**\n\n${description}`;
	}
	return description || title || undefined;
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
