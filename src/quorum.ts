import { Squirrel } from "./squirrel";
import { resolveQuorum } from "./utils";
import { DEFAULTS, squirrelTimeKey } from "./vars";

export type QuorumMode = "best-effort" | "soft" | "strict";

export interface QuorumStatus {
	required: number;
	actual: number;
	mode: QuorumMode;
}

const STATUS = Symbol.for("squirrel.quorum.status");

export function evaluateQuorum(
	squirrel: Squirrel,
	configured: number | "majority" | undefined,
	fallback: number,
	total: number,
	actual: number,
	errorPrefix: string,
): QuorumStatus | null {
	if (configured === undefined) return null;

	const required = resolveQuorum(configured, fallback, total);
	if (actual >= required) return null;

	const mode = (squirrel.config.quorumMode ??
		DEFAULTS.quorumMode) as QuorumMode;
	const status = {
		required,
		actual,
		mode,
	};
	if (mode === "strict")
		throw new Error(`${errorPrefix} Quorum not met: ${actual}/${required}`);
	if (mode === "best-effort") return null;
	return status;
}

export class QuorumResult<T> {
	constructor(
		public value: T,
		public status: QuorumStatus,
	) {}
}

export function withQuorum<T>(
	value: T,
	status: QuorumStatus | null,
): T | QuorumResult<T> {
	return status ? new QuorumResult(value, status) : value;
}

export function attachQuorum<T>(value: T, status: QuorumStatus | null): T {
	if (!status || !value || typeof value !== "object") return value;
	Object.defineProperty(value, STATUS, {
		value: status,
		enumerable: false,
		configurable: true,
	});
	return value;
}

export function readQuorumStatus(value: any): QuorumStatus | undefined {
	return value?.[STATUS];
}

export function dedupeLww(rows: any[]) {
	const grouped = new Map<string, any>();
	const output: any[] = [];

	for (const row of rows) {
		if (!row || typeof row !== "object") {
			output.push(row);
			continue;
		}
		if (row._id == null) {
			const copy = {
				...row,
			};
			delete copy[squirrelTimeKey];
			output.push(copy);
			continue;
		}
		const key = String(row._id);
		const current = grouped.get(key);
		if (
			!current ||
			(row[squirrelTimeKey] ?? 0) > (current[squirrelTimeKey] ?? 0)
		)
			grouped.set(key, {
				...row,
			});
	}

	for (const row of grouped.values()) {
		delete row[squirrelTimeKey];
		output.push(row);
	}

	return output;
}
