import {
	assertSafeFieldPath,
	isUnsafeKey,
	lastPathPart,
	parseListLiteral,
	parseLiteral,
} from "#sql/utils";

type QueryObject = Record<string, any>;

const operators: Record<string, string> = {
	"=": null,
	"<": "$lt",
	">": "$gt",
	"<=": "$lte",
	">=": "$gte",
	"!=": "$not",
	"<>": "$not",
	IN: "$in",
	"NOT IN": "$nin",
	"NOT ANY": "$nin",
	IS: null,
	"IS NOT": "$not",
};

const JS_TYPES = new Set([
	"string",
	"number",
	"boolean",
	"bigint",
	"symbol",
	"undefined",
	"function",
	"object",
]);

const LIST_OPERATORS = new Set([
	"IN",
	"NOT IN",
	"ANY",
	"NOT ANY",
	"ALL",
	"NOT ALL",
]);

function escapeRegex(string: string) {
	return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function likeToRegex(pattern: string, caseInsensitive: boolean = false) {
	const escaped = escapeRegex(pattern);
	const converted = escaped.replace(/%/g, ".*").replace(/_/g, ".");
	return new RegExp(`^${converted}$`, caseInsensitive ? "i" : "");
}

function likeCondition(
	key: string,
	pattern: string,
	caseInsensitive: boolean,
	negate: boolean,
) {
	const startsWithOp = caseInsensitive ? "$iStartsWith" : "$startsWith";
	const endsWithOp = caseInsensitive ? "$iEndsWith" : "$endsWith";
	const prefixOnly =
		pattern.endsWith("%") &&
		!pattern.slice(0, -1).includes("%") &&
		!pattern.slice(0, -1).includes("_");
	const suffixOnly =
		pattern.startsWith("%") &&
		!pattern.slice(1).includes("%") &&
		!pattern.slice(1).includes("_");

	let condition: QueryObject;
	if (prefixOnly) {
		condition = {
			[startsWithOp]: {
				[key]: pattern.slice(0, -1),
			},
		};
	} else if (suffixOnly) {
		condition = {
			[endsWithOp]: {
				[key]: pattern.slice(1),
			},
		};
	} else {
		condition = {
			$regex: {
				[key]: likeToRegex(pattern, caseInsensitive),
			},
		};
	}

	return negate
		? {
				$not: condition,
			}
		: condition;
}

function mergeQueries(target: QueryObject, source: QueryObject) {
	for (const [key, value] of Object.entries(source)) {
		if (isUnsafeKey(key)) continue;
		if (key.startsWith("$")) {
			target[key] = value;
			continue;
		}
		const existing = target[key];
		if (
			existing !== undefined &&
			typeof existing === "object" &&
			existing !== null &&
			!Array.isArray(existing)
		) {
			Object.assign(existing, value);
		} else {
			target[key] = value;
		}
	}
}

function tokenizeWhere(input: string) {
	const tokens: string[] = [];
	let current = "";
	let quote: string | undefined;
	const pushCurrent = () => {
		if (current) tokens.push(current);
		current = "";
	};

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
			continue;
		}
		if (char === "'" || char === '"' || char === "`") {
			quote = char;
			current += char;
		} else if (/\s/.test(char)) {
			pushCurrent();
		} else if (char === "(" || char === ")") {
			pushCurrent();
			tokens.push(char);
		} else if ("=<>!".includes(char)) {
			pushCurrent();
			const pair = input.slice(i, i + 2);
			if (
				[
					"<=",
					">=",
					"!=",
					"<>",
				].includes(pair)
			) {
				tokens.push(pair);
				i++;
			} else {
				tokens.push(char);
			}
		} else {
			current += char;
		}
	}
	pushCurrent();

	if (quote)
		throw new Error(`Unterminated string literal starting with ${quote}`);
	return tokens;
}

export function parseWhere(where: string): QueryObject {
	if (!where) return {};
	const trimmed = where.trim();
	if (trimmed === "" || trimmed === "1") return {};
	if (trimmed === "0" || /^FALSE$/i.test(trimmed))
		return {
			$or: [],
		};

	const tokens = tokenizeWhere(trimmed);
	const frames: Array<{
		current: QueryObject;
		operatorStack: string[];
		stack: any[];
		negate: boolean;
	}> = [];
	let current: QueryObject = {};
	let operatorStack: string[] = [];
	let stack: any[] = [];
	let pendingNot = false;

	const addCondition = (condition: QueryObject) => {
		if (pendingNot) {
			const negated = current.$not || (current.$not = {});
			mergeQueries(negated, condition);
			pendingNot = false;
		} else {
			mergeQueries(current, condition);
		}
	};

	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token === "(") {
			frames.push({
				current,
				operatorStack,
				stack,
				negate: pendingNot,
			});
			pendingNot = false;
			current = {};
			operatorStack = [];
			stack = [];
			continue;
		}
		if (token === ")") {
			if (frames.length === 0) throw new Error("Unmatched closing parenthesis");
			let groupedQuery: QueryObject = current;
			if (stack.length > 0) {
				stack.push(current);
				groupedQuery = {
					$or: stack,
				};
			}

			const frame = frames.pop()!;
			if (frame.negate)
				groupedQuery = {
					$not: groupedQuery,
				};

			const parentCurrent = frame.current;
			const parentOperatorStack = frame.operatorStack;
			const parentStack = frame.stack;
			if (parentOperatorStack.length > 0) {
				const op = parentOperatorStack.pop();
				if (op === "OR") {
					parentStack.push(parentCurrent);
					current = groupedQuery;
				} else if (op === "AND") {
					const newCurrent: QueryObject = {};
					mergeQueries(newCurrent, parentCurrent);
					mergeQueries(newCurrent, groupedQuery);
					current = newCurrent;
				} else {
					current = groupedQuery;
				}
			} else {
				const newCurrent: QueryObject = {};
				mergeQueries(newCurrent, parentCurrent);
				mergeQueries(newCurrent, groupedQuery);
				current = newCurrent;
			}

			operatorStack = parentOperatorStack;
			stack = parentStack;
			continue;
		}

		const upperToken = token.toUpperCase();
		if (upperToken === "AND" || upperToken === "OR") {
			operatorStack.push(upperToken);
			continue;
		}
		if (upperToken === "NOT") {
			const next = tokens[i + 1]?.toUpperCase();
			if (next === "EXISTS" && tokens[i + 2]) {
				const field = tokens[i + 2];
				assertSafeFieldPath(field, "WHERE field");
				addCondition({
					$exists: {
						[lastPathPart(field)]: false,
					},
				});
				i += 2;
				continue;
			}
			pendingNot = true;
			continue;
		}

		if (
			operatorStack.length &&
			operatorStack[operatorStack.length - 1] === "OR"
		) {
			stack.push(current);
			current = {};
			operatorStack.pop();
		}

		const key = lastPathPart(token);
		assertSafeFieldPath(token, "WHERE field");
		let opToken = tokens[++i]?.trim();
		if (opToken) {
			const upperOp = opToken.toUpperCase();
			const nextToken = tokens[i + 1]?.trim().toUpperCase();
			const afterNext = tokens[i + 2]?.trim().toUpperCase();

			if (
				upperOp === "NOT" &&
				[
					"IN",
					"LIKE",
					"ILIKE",
					"ANY",
					"ALL",
					"BETWEEN",
					"EXISTS",
					"SIZE",
					"TYPE",
				].includes(nextToken)
			) {
				opToken = `NOT ${nextToken}`;
				i++;
			} else if (upperOp === "IS") {
				if (nextToken === "NOT" && afterNext === "TYPE") {
					opToken = "IS NOT TYPE";
					i += 2;
				} else if (nextToken === "TYPE") {
					opToken = "IS TYPE";
					i++;
				} else if (nextToken === "NOT") {
					opToken = "IS NOT";
					i++;
				}
			}
		}

		const upperOp = opToken?.toUpperCase();
		if (upperOp === "EXISTS" || upperOp === "NOT EXISTS") {
			addCondition({
				$exists: {
					[key]: upperOp !== "NOT EXISTS",
				},
			});
			continue;
		}

		let value: any = tokens[++i]?.trim();
		if (!key || !opToken || value === undefined) {
			throw new Error(formatConditionError(key, opToken, value));
		}
		if (isOperatorToken(value)) {
			throw new Error(
				`Invalid value for WHERE key '${key}' near '${key} ${opToken} ${value}'`,
			);
		}

		value = parseLiteral(value);

		if (upperOp === "IS TYPE" || upperOp === "IS NOT TYPE") {
			const type = String(value).toLowerCase();
			if (!JS_TYPES.has(type))
				throw new Error(`Invalid type '${value}' in WHERE`);
			const condition = {
				$type: {
					[key]: type,
				},
			};
			addCondition(
				upperOp === "IS NOT TYPE"
					? {
							$not: condition,
						}
					: condition,
			);
			continue;
		}

		if (LIST_OPERATORS.has(upperOp)) {
			let raw = value;
			if (raw === "(") {
				let collected = "(";
				while (i < tokens.length - 1) {
					const next = tokens[++i];
					collected += next;
					if (next === ")") break;
				}
				raw = collected;
			}
			const values = parseListLiteral(raw);
			if (upperOp === "ALL" || upperOp === "NOT ALL") {
				const condition = {
					$arrIncAll: {
						[key]: values,
					},
				};
				addCondition(
					upperOp === "NOT ALL"
						? {
								$not: condition,
							}
						: condition,
				);
			} else if (upperOp === "NOT IN" || upperOp === "NOT ANY") {
				addCondition({
					$nin: {
						[key]: values,
					},
				});
			} else {
				addCondition({
					$in: {
						[key]: values,
					},
				});
			}
			continue;
		}

		if (
			upperOp === "LIKE" ||
			upperOp === "NOT LIKE" ||
			upperOp === "ILIKE" ||
			upperOp === "NOT ILIKE"
		) {
			if (typeof value !== "string") {
				throw new Error(`LIKE value must be a string, got ${value}`);
			}
			addCondition(
				likeCondition(
					key,
					value,
					upperOp.includes("ILIKE"),
					upperOp.startsWith("NOT"),
				),
			);
			continue;
		}

		if (upperOp === "BETWEEN" || upperOp === "NOT BETWEEN") {
			const andToken = tokens[++i]?.trim();
			if (!andToken || andToken.toUpperCase() !== "AND") {
				throw new Error("BETWEEN expects AND, got " + andToken);
			}
			let val2 = tokens[++i]?.trim();
			if (val2 === undefined || isOperatorToken(val2))
				throw new Error("Invalid value for BETWEEN, got " + val2);
			val2 = parseLiteral(val2);
			const condition = {
				$between: {
					[key]: [
						value,
						val2,
					],
				},
			};
			addCondition(
				upperOp === "NOT BETWEEN"
					? {
							$not: condition,
						}
					: condition,
			);
			continue;
		}

		if (upperOp === "SIZE" || upperOp === "NOT SIZE") {
			if (typeof value !== "number")
				throw new Error(`SIZE expects a number, got ${value}`);
			const condition = {
				$size: {
					[key]: value,
				},
			};
			addCondition(
				upperOp === "NOT SIZE"
					? {
							$not: condition,
						}
					: condition,
			);
			continue;
		}

		const mappedOp = operators[opToken.toUpperCase()];
		if (mappedOp !== undefined) {
			addCondition(
				mappedOp === null
					? {
							[key]: value,
						}
					: {
							[mappedOp]: {
								[key]: value,
							},
						},
			);
		} else {
			throw new Error(
				`Unsupported WHERE operator '${opToken}' for key '${key}'`,
			);
		}
	}

	if (frames.length > 0) {
		throw new Error("Unmatched opening parenthesis in WHERE clause");
	}

	const lastToken = tokens[tokens.length - 1]?.toUpperCase();
	if (lastToken === "AND" || lastToken === "OR") {
		throw new Error(`Dangling WHERE operator '${lastToken}'`);
	}

	if (stack.length > 0) {
		stack.push(current);
		return {
			$or: stack,
		};
	}

	return current;
}

function isOperatorToken(value: any) {
	return typeof value === "string" && /^(=|!=|<>|<|>|<=|>=)$/i.test(value);
}

function formatConditionError(key?: string, opToken?: string, value?: any) {
	const parts = [
		key,
		opToken,
		value,
	]
		.filter(v => v !== undefined && v !== "")
		.join(" ");

	if (!key) return "Invalid WHERE condition: missing key";
	if (!opToken)
		return `Invalid WHERE condition for key '${key}': missing operator`;
	if (value === undefined)
		return `Invalid WHERE condition for key '${key}': missing value near '${parts}'`;

	return `Invalid WHERE condition near '${parts}'`;
}
