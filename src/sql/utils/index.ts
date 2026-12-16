import { VQuery } from "@wxn0brp/db-core/types/query";
import { ValtheraQuery } from "../../types";

export const COLLECTION_SRC = '`[^`]+`|"[^"]+"|[\\w/]+';
const UNSAFE_KEYS = new Set([
	"__proto__",
	"constructor",
	"prototype",
]);
const FIELD_PART_SRC = '`[^`]+`|"[^"]+"|[\\w/]+';
export const FIELD_SRC = `(?:${FIELD_PART_SRC})(?:\\.(?:${FIELD_PART_SRC}))*`;
const NUMERIC_SRC = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?";

export function parseReturn(
	method: string,
	collection: string = "",
	query: VQuery = {},
): ValtheraQuery {
	if (collection) query.collection = collection;
	return {
		method,
		query,
	};
}

export function isQuotedValue(str: string) {
	const trimmed = str.trim();
	if (trimmed.length < 2) return false;
	const quote = trimmed[0];
	return (
		(quote === "'" || quote === '"' || quote === "`") &&
		trimmed[trimmed.length - 1] === quote
	);
}

export function isNumericLiteral(str: string) {
	return new RegExp(`^${NUMERIC_SRC}$`, "i").test(str.trim());
}

/** SQL literal: NULL, TRUE/FALSE, quoted string or number. */
export function parseLiteral(value: string | null | undefined): any {
	if (value === null || value === undefined) return null;
	const trimmed = value.trim();
	if (/^NULL$/i.test(trimmed)) return null;
	if (/^TRUE$/i.test(trimmed)) return true;
	if (/^FALSE$/i.test(trimmed)) return false;
	if (isQuotedValue(trimmed)) return unquoteValue(trimmed);
	if (trimmed === "") return "";
	if (isNumericLiteral(trimmed)) return Number(trimmed);
	return trimmed;
}

export function unquoteValue(str: string) {
	const trimmed = str.trim();
	const quote = trimmed[0];
	if (
		(quote === "'" || quote === '"' || quote === "`") &&
		trimmed[trimmed.length - 1] === quote
	) {
		const inner = trimmed.slice(1, -1);
		return inner
			.replace(new RegExp(`${quote}${quote}`, "g"), quote)
			.replace(/\\(['"`\\])/g, "$1");
	}
	return trimmed;
}

export function parseListLiteral(value: string) {
	const trimmed = value.trim();
	if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) {
		throw new Error(`Invalid list syntax near '${value}'`);
	}
	return splitOutsideQuotes(trimmed.slice(1, -1), ",")
		.filter(Boolean)
		.map(parseLiteral);
}

/** Split on a single-char separator, ignoring separators inside quotes. */
export function splitOutsideQuotes(input: string, separator: string) {
	const parts: string[] = [];
	let current = "";
	let quote: string | undefined;

	for (let i = 0; i < input.length; i++) {
		const char = input[i];
		if (quote) {
			current += char;
			if (char === "\\" && quote !== "`" && i + 1 < input.length) {
				current += input[++i];
			} else if (char === quote) {
				if (input[i + 1] === quote) current += input[++i];
				else quote = undefined;
			}
		} else if (char === "'" || char === '"' || char === "`") {
			quote = char;
			current += char;
		} else if (char === separator) {
			parts.push(current.trim());
			current = "";
		} else {
			current += char;
		}
	}

	parts.push(current.trim());
	return parts;
}

function findCharOutsideQuotes(input: string, char: string) {
	let quote: string | undefined;

	for (let i = 0; i < input.length; i++) {
		const current = input[i];
		if (quote) {
			if (current === "\\" && quote !== "`") {
				i++;
			} else if (current === quote) {
				if (input[i + 1] === quote) i++;
				else quote = undefined;
			}
			continue;
		}
		if (current === "'" || current === '"' || current === "`") {
			quote = current;
		} else if (current === char) {
			return i;
		}
	}

	return -1;
}

export function parseAssignmentPairs(setString: string) {
	return splitOutsideQuotes(setString, ",")
		.filter(Boolean)
		.map(pair => {
			const equalIndex = findCharOutsideQuotes(pair, "=");
			if (equalIndex === -1) throw new Error(`Invalid assignment '${pair}'`);
			const key = stripIdentQuotes(pair.slice(0, equalIndex).trim());
			assertSafeFieldPath(key, "SET field");
			return {
				key,
				value: pair.slice(equalIndex + 1).trim(),
			};
		});
}

function matchArithmetic(value: string, key: string) {
	if (isQuotedValue(value)) return undefined;
	const match = value.match(
		new RegExp(`^(.+?)\\s*([+-])\\s*(${NUMERIC_SRC})$`),
	);
	if (!match || normalizeFieldPath(match[1]) !== normalizeFieldPath(key))
		return undefined;
	return {
		operator: match[2] === "+" ? "$inc" : "$dec",
		amount: Number(match[3]),
	};
}

/** SET assignments, mapping `field = field + n` to core $inc/$dec. */
export function parseUpdateSet(setString: string) {
	const updater: Record<string, any> = {};
	for (const { key, value } of parseAssignmentPairs(setString)) {
		const arithmetic = matchArithmetic(value, key);
		if (arithmetic) {
			const bucket: Record<string, number> = (updater[arithmetic.operator] ||=
				{});
			bucket[key] = arithmetic.amount;
		} else {
			updater[key] = parseLiteral(value);
		}
	}
	return updater;
}

export function parseSet(setString: string) {
	return Object.fromEntries(
		parseAssignmentPairs(setString).map(({ key, value }) => [
			key,
			parseLiteral(value),
		]),
	);
}

function scanQuotes(input: string) {
	let quote: string | undefined;

	for (let i = 0; i < input.length; i++) {
		const char = input[i];
		if (quote) {
			if (char === "\\" && quote !== "`" && i + 1 < input.length) {
				i++;
			} else if (char === quote) {
				if (input[i + 1] === quote) i++;
				else quote = undefined;
			}
			continue;
		}
		if (char === "'" || char === '"' || char === "`") quote = char;
	}

	return quote;
}

export function stripSqlComments(input: string) {
	let output = "";
	let quote: string | undefined;

	for (let i = 0; i < input.length; i++) {
		const char = input[i];
		if (quote) {
			output += char;
			if (char === "\\" && quote !== "`" && i + 1 < input.length) {
				output += input[++i];
			} else if (char === quote) {
				if (input[i + 1] === quote) output += input[++i];
				else quote = undefined;
			}
			continue;
		}
		if (char === "'" || char === '"' || char === "`") {
			quote = char;
			output += char;
			continue;
		}
		if (char === "-" && input[i + 1] === "-") {
			while (i < input.length && input[i] !== "\n") i++;
			output += " ";
			continue;
		}
		if (char === "/" && input[i + 1] === "*") {
			i += 2;
			while (i < input.length && !(input[i] === "*" && input[i + 1] === "/"))
				i++;
			i++;
			output += " ";
			continue;
		}
		output += char;
	}

	return output;
}

export function normalizeQuery(query: string) {
	if (typeof query !== "string") throw new Error("SQL query must be a string");
	return stripSqlComments(query)
		.replace(/\s+/g, " ")
		.trim()
		.replace(/;+$/g, "")
		.trim();
}

export function assertBalancedQuotes(input: string) {
	const quote = scanQuotes(input);
	if (quote)
		throw new Error(`Unterminated string literal starting with ${quote}`);
}

export function splitSqlStatements(input: string) {
	const statements: string[] = [];
	let current = "";
	let quote: string | undefined;

	for (let i = 0; i < input.length; i++) {
		const char = input[i];
		current += char;
		if (quote) {
			if (char === "\\" && quote !== "`" && i + 1 < input.length) {
				current += input[++i];
			} else if (char === quote) {
				if (input[i + 1] === quote) current += input[++i];
				else quote = undefined;
			}
			continue;
		}
		if (char === "'" || char === '"' || char === "`") quote = char;
		else if (char === ";") {
			statements.push(current.slice(0, -1).trim());
			current = "";
		}
	}

	if (current.trim()) statements.push(current.trim());
	return statements.filter(Boolean);
}

export function removeQuotes(str: string) {
	return str.replace(/^['"`]|['"`]$/g, "");
}

/** Strip surrounding identifier quotes (backticks or double quotes). */
export function stripIdentQuotes(str: string) {
	const trimmed = str.trim();
	if (
		(trimmed.startsWith("`") && trimmed.endsWith("`")) ||
		(trimmed.startsWith('"') && trimmed.endsWith('"'))
	)
		return trimmed.slice(1, -1);
	return trimmed;
}

/** Field names core filters out as prototype pollution hazards. */
export function isUnsafeKey(key: string) {
	return UNSAFE_KEYS.has(key);
}

/** Reject field names that core would silently ignore. */
export function assertSafeFieldPath(value: string, context: string = "field") {
	const parts = splitOutsideQuotes(value.trim(), ".").map(stripIdentQuotes);
	for (const part of parts) {
		if (isUnsafeKey(part))
			throw new Error(`Unsafe ${context} '${part}' is not allowed`);
	}
}

/** Last field in a path: `users`.`id` -> id */
export function lastPathPart(value: string) {
	const parts = splitOutsideQuotes(value.trim(), ".");
	return stripIdentQuotes(parts[parts.length - 1]);
}

/** Field path without the document/collection qualifier: `users`.`id` -> id */
export function normalizeFieldPath(value: string, collection?: string) {
	const parts = splitOutsideQuotes(value.trim(), ".").map(stripIdentQuotes);
	if (
		collection &&
		parts.length > 1 &&
		parts[0] === collection &&
		parts[1] !== "*"
	)
		parts.shift();
	return parts.join(".");
}

export function parseNum(str: string | null) {
	return parseLiteral(str);
}
