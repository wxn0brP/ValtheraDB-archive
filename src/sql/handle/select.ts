import {
	COLLECTION_SRC,
	FIELD_SRC,
	isQuotedValue,
	normalizeFieldPath,
	parseReturn,
	splitOutsideQuotes,
	stripIdentQuotes,
} from "#sql/utils";
import { parseWhere } from "#sql/where";
import { Opts, ValtheraQuery } from "#types.js";
import { JoinToRelationsEngine } from "#sql/utils/join.util";
import type { DbFindOpts } from "@wxn0brp/db-core/types/options";

type SelectClauses = {
	mainQueryPart: string;
	whereClauseStr?: string;
	groupClauseStr?: string;
	dbFindOpts: DbFindOpts;
};

type ClauseName =
	| "WHERE"
	| "GROUP BY"
	| "ORDER BY"
	| "LIMIT"
	| "OFFSET"
	| "REVERSE";

const CLAUSE_NAMES: ClauseName[] = [
	"WHERE",
	"GROUP BY",
	"ORDER BY",
	"LIMIT",
	"OFFSET",
	"REVERSE",
];
const JOIN_PREFIX =
	"(?:(?:INNER|LEFT|RIGHT|FULL|CROSS)\\s+(?:OUTER\\s+)?)?JOIN";

export function handleSelect(query: string, opts?: Opts): ValtheraQuery {
	const { mainQueryPart, whereClauseStr, groupClauseStr, dbFindOpts } =
		parseSelectClauses(query);

	const match = mainQueryPart.match(
		new RegExp(
			`SELECT\\s+(.+?)\\s+FROM\\s+(${COLLECTION_SRC})((?:\\s+${JOIN_PREFIX}\\s+.+)*)?`,
			"i",
		),
	);
	if (!match) throw new Error(formatSelectSyntaxError(mainQueryPart));

	const rawColumnsPart = match[1].trim();
	const distinct = /^DISTINCT\b/i.test(rawColumnsPart);
	const columnsPart = distinct
		? rawColumnsPart.replace(/^DISTINCT\s+/i, "").trim()
		: rawColumnsPart;
	const collection = stripIdentQuotes(match[2]);
	const joinPart = match[3] || "";
	const whereClause = whereClauseStr ? parseWhere(whereClauseStr) : {};

	if (distinct)
		dbFindOpts.distinct = parseDistinctField(columnsPart, collection);

	if (isCountStarSelect(columnsPart)) {
		assertCountStarAllowed({
			groupClauseStr,
			joinPart,
			dbFindOpts,
		});
		return parseReturn("count", collection, {
			search: whereClause,
		});
	}
	assertNoCountStar(columnsPart);

	const findOpts = parseSelectClause(columnsPart, collection);
	Object.assign(dbFindOpts, parseAggregateSelectClause(columnsPart));
	if (groupClauseStr !== undefined) {
		dbFindOpts.groupBy = parseGroupClause(groupClauseStr);
	}

	if (joinPart && opts?.defaultDbKey) {
		const joinClauses = parseJoinClauses(joinPart);
		const relationsEngine = new JoinToRelationsEngine(
			opts.defaultDbKey,
			opts.tableDbMap,
		);
		const relations = relationsEngine.buildRelations(
			joinClauses,
			collection,
			parseJoinTables(joinPart),
		);
		const path = [
			opts.defaultDbKey,
			collection,
		];

		return {
			method: "relation-find",
			query: {},
			relation: [
				path,
				whereClause,
				relations,
				findOpts,
				dbFindOpts,
			],
		};
	}

	return parseReturn("find", collection, {
		search: whereClause,
		findOpts,
		dbFindOpts,
	});
}

function parseSelectClauses(query: string): SelectClauses {
	const offsetIndex = findNumericClauseIndex(query, "OFFSET");
	const indexes: Record<ClauseName, number> = {
		WHERE: findKeywordOutsideQuotes(query, "WHERE"),
		"GROUP BY": findKeywordOutsideQuotes(query, "GROUP BY"),
		"ORDER BY": findKeywordOutsideQuotes(query, "ORDER BY"),
		LIMIT: findNumericClauseIndex(
			query,
			"LIMIT",
			offsetIndex === -1 ? query.length : offsetIndex,
		),
		OFFSET: offsetIndex,
		REVERSE: findReverseClauseIndex(query),
	};
	const clauses = CLAUSE_NAMES.map(name => ({
		name,
		index: indexes[name],
	}))
		.filter(clause => clause.index !== -1)
		.sort((a, b) => a.index - b.index);
	const mainEnd = clauses.length ? clauses[0].index : query.length;
	const mainQueryPart = query.substring(0, mainEnd).trim();

	const clauseText = (name: ClauseName) => {
		const index = indexes[name];
		if (index === -1) return undefined;
		const next = clauses.find(clause => clause.index > index);
		const end = next ? next.index : query.length;
		return query.substring(index + name.length, end).trim();
	};

	const whereClauseStr = clauseText("WHERE");
	const groupClauseStr = clauseText("GROUP BY");
	const orderClauseStr = clauseText("ORDER BY");
	const limitClauseStr = clauseText("LIMIT");
	const offsetClauseStr = clauseText("OFFSET");

	const dbFindOpts: DbFindOpts = {};
	if (orderClauseStr !== undefined)
		Object.assign(dbFindOpts, parseOrderClause(orderClauseStr));
	if (limitClauseStr !== undefined)
		Object.assign(dbFindOpts, parseLimitClause(limitClauseStr));
	if (offsetClauseStr !== undefined)
		dbFindOpts.offset = parseNonNegativeIntegerClause(
			"OFFSET",
			offsetClauseStr,
		);
	if (indexes.REVERSE !== -1) dbFindOpts.reverse = true;

	return {
		mainQueryPart,
		whereClauseStr,
		groupClauseStr,
		dbFindOpts,
	};
}

function findKeywordOutsideQuotes(
	input: string,
	keyword: string,
	start: number = 0,
): number {
	const upperInput = input.toUpperCase();
	const upperKeyword = keyword.toUpperCase();
	let quote: string | undefined;

	for (let i = start; i <= input.length - keyword.length; i++) {
		const char = input[i];
		if (
			(char === "'" || char === '"' || char === "`") &&
			input[i - 1] !== "\\"
		) {
			quote = quote === char ? undefined : quote || char;
			continue;
		}
		if (quote) continue;

		if (
			upperInput.startsWith(upperKeyword, i) &&
			hasKeywordBoundary(input, i, keyword.length)
		) {
			return i;
		}
	}

	return -1;
}

function findNumericClauseIndex(
	input: string,
	keyword: "LIMIT" | "OFFSET",
	nextIndex: number = input.length,
): number {
	let searchStart = 0;

	while (searchStart < input.length) {
		const keywordIndex = findKeywordOutsideQuotes(input, keyword, searchStart);
		if (keywordIndex === -1) return -1;

		const valuePart = input
			.substring(keywordIndex + keyword.length, nextIndex)
			.trim();
		if (/^[=<>!]/.test(valuePart)) {
			searchStart = keywordIndex + keyword.length;
			continue;
		}
		if (!/^\d+(?:\s*,\s*\d+)?$/.test(valuePart))
			throw new Error(`Invalid ${keyword} value`);

		return keywordIndex;
	}

	return -1;
}

function findReverseClauseIndex(input: string): number {
	let searchStart = 0;

	while (searchStart < input.length) {
		const keywordIndex = findKeywordOutsideQuotes(
			input,
			"REVERSE",
			searchStart,
		);
		if (keywordIndex === -1) return -1;

		const valuePart = input.substring(keywordIndex + "REVERSE".length).trim();
		if (/^[=<>!]/.test(valuePart)) {
			searchStart = keywordIndex + "REVERSE".length;
			continue;
		}
		if (
			valuePart &&
			!/^(LIMIT|OFFSET|ORDER\s+BY|GROUP\s+BY)\b/i.test(valuePart)
		) {
			throw new Error("Invalid REVERSE syntax");
		}

		return keywordIndex;
	}

	return -1;
}

function hasKeywordBoundary(input: string, index: number, length: number) {
	const before = input[index - 1];
	const after = input[index + length];
	return (!before || /\s/.test(before)) && (!after || /\s/.test(after));
}

function parseOrderClause(orderClause: string): DbFindOpts {
	if (/^random\(\)$/i.test(orderClause)) {
		return {
			sortBy: "random()",
		};
	}

	const fields = splitOutsideQuotes(orderClause, ",")
		.filter(Boolean)
		.map(part => {
			const match = part.match(
				new RegExp(`^(${FIELD_SRC})(?:\\s+(ASC|DESC))?$`, "i"),
			);
			if (!match) throw new Error(`Invalid ORDER BY syntax near '${part}'`);
			return {
				field: normalizeFieldPath(match[1]),
				asc: match[2]?.toUpperCase() !== "DESC",
			};
		});
	if (!fields.length)
		throw new Error(
			`Invalid ORDER BY syntax near '${orderClause || "ORDER BY"}'`,
		);

	if (fields.length === 1)
		return {
			sortBy: fields[0].field,
			sortAsc: fields[0].asc,
		};

	return {
		sortBy: fields.map(field => ({
			field: field.field,
			asc: field.asc,
		})),
	};
}

function parseLimitClause(limitClause: string): DbFindOpts {
	const parts = splitOutsideQuotes(limitClause, ",").filter(Boolean);
	if (parts.length === 1)
		return {
			limit: parseNonNegativeIntegerClause("LIMIT", parts[0]),
		};
	if (parts.length === 2) {
		const offset = parseNonNegativeIntegerClause("LIMIT", parts[0]);
		const limit = parseNonNegativeIntegerClause("LIMIT", parts[1]);
		return {
			limit,
			offset,
		};
	}
	throw new Error("Invalid LIMIT value");
}

function parseNonNegativeIntegerClause(
	name: "LIMIT" | "OFFSET",
	clause: string,
) {
	if (!/^\d+$/.test(clause)) throw new Error(`Invalid ${name} value`);
	return Number(clause);
}

function parseAggregateSelectClause(selectClause: string): DbFindOpts {
	const dbFindOpts: DbFindOpts = {};

	for (const part of splitSelectParts(selectClause)) {
		const aggregateStart = part.match(/^(MIN|MAX|AVG|COUNT|SUM)\b/i);
		const match = part.match(
			new RegExp(
				`^(MIN|MAX|AVG|COUNT|SUM)\\(\\s*(${FIELD_SRC})\\s*\\)(?:\\s+AS\\s+(${FIELD_SRC}))?$`,
				"i",
			),
		);
		if (aggregateStart && !match) {
			throw new Error(`Invalid aggregate expression '${part}'`);
		}
		if (!match) continue;

		const aggregate = match[1].toLowerCase() as
			| "min"
			| "max"
			| "avg"
			| "count"
			| "sum";
		const field = normalizeFieldPath(match[2]);
		const alias = match[3]
			? stripIdentQuotes(match[3])
			: `${aggregate}_${field.replace(/[./]/g, "_")}`;
		dbFindOpts[aggregate] ||= {};
		dbFindOpts[aggregate]![alias] = field;
	}

	return dbFindOpts;
}

function isCountStarSelect(selectClause: string) {
	return /^COUNT\(\s*\*\s*\)$/i.test(selectClause);
}

function assertCountStarAllowed({
	groupClauseStr,
	joinPart,
	dbFindOpts,
}: {
	groupClauseStr?: string;
	joinPart: string;
	dbFindOpts: DbFindOpts;
}) {
	if (groupClauseStr !== undefined)
		throw new Error("COUNT(*) does not support GROUP BY");
	if (joinPart) throw new Error("COUNT(*) does not support JOIN");

	const clauseNames: Record<string, string> = {
		limit: "LIMIT",
		offset: "OFFSET",
		reverse: "REVERSE",
		sortBy: "ORDER BY",
	};
	for (const [clause, name] of Object.entries(clauseNames)) {
		if (dbFindOpts[clause as keyof DbFindOpts] !== undefined)
			throw new Error(`COUNT(*) does not support ${name}`);
	}
}

function assertNoCountStar(selectClause: string) {
	for (const part of splitSelectParts(selectClause)) {
		if (/^COUNT\(\s*\*\s*\)$/i.test(part))
			throw new Error("COUNT(*) must be used alone, not with other columns");
	}
}

function parseGroupClause(groupClause: string) {
	const groupBy = splitOutsideQuotes(groupClause, ",")
		.filter(Boolean)
		.map(field => normalizeFieldPath(field));
	if (!groupBy.length)
		throw new Error("Invalid GROUP BY syntax near 'GROUP BY'");
	const invalidKey = groupBy.find(key => !/^[\w./]+$/.test(key));
	if (invalidKey) throw new Error(`Invalid GROUP BY key '${invalidKey}'`);
	return groupBy.length === 1 ? groupBy[0] : groupBy;
}

function formatSelectSyntaxError(query: string) {
	if (!/^SELECT\b/i.test(query)) return `Invalid SELECT syntax near '${query}'`;
	if (!/\bFROM\b/i.test(query)) return "Invalid SELECT syntax: missing FROM";

	const columns = query.match(/^SELECT\s*(.*?)\s+FROM\b/i)?.[1]?.trim();
	if (!columns) return "Invalid SELECT syntax: missing select list before FROM";

	const collection = query.match(/\bFROM\s*([^\s]*)/i)?.[1]?.trim();
	if (!collection)
		return "Invalid SELECT syntax: missing collection after FROM";
	if (!new RegExp(`^(${COLLECTION_SRC})$`, "i").test(collection))
		return `Invalid SELECT collection '${collection}'`;

	return `Invalid SELECT syntax near '${query}'`;
}

type JoinInfo = {
	table: string;
	alias: string;
	conditionText: string;
};

function getJoins(joinPart: string): JoinInfo[] {
	const joins: JoinInfo[] = [];
	const joinRegex = new RegExp(
		`\\s+${JOIN_PREFIX}\\s+(${COLLECTION_SRC})(?:\\s+(?:AS\\s+)?(${COLLECTION_SRC}))?\\s+ON\\s+([\\s\\S]*?)(?=\\s+${JOIN_PREFIX}\\s+|$)`,
		"gi",
	);
	let match: RegExpExecArray | null;
	while ((match = joinRegex.exec(joinPart)) !== null) {
		const table = stripIdentQuotes(match[1]);
		const aliasCandidate = match[2] ? stripIdentQuotes(match[2]) : table;
		joins.push({
			table,
			alias: aliasCandidate.toUpperCase() === "ON" ? table : aliasCandidate,
			conditionText: match[3],
		});
	}
	return joins;
}

export function parseJoinClauses(joinPart: string): Record<string, string> {
	const joinClauses: Record<string, string> = {};
	const conditionRegex = new RegExp(
		`(${FIELD_SRC})\\s*=\\s*(${FIELD_SRC})`,
		"gi",
	);
	for (const join of getJoins(joinPart)) {
		const conditions: string[] = [];
		let conditionMatch: RegExpExecArray | null;
		while (
			(conditionMatch = conditionRegex.exec(join.conditionText)) !== null
		) {
			conditions.push(
				`${normalizeFieldPath(conditionMatch[1])} = ${normalizeFieldPath(conditionMatch[2])}`,
			);
		}
		if (!conditions.length)
			throw new Error(`Invalid JOIN condition for '${join.alias}'`);
		joinClauses[join.alias] = conditions.join(" AND ");
	}
	return joinClauses;
}

export function parseJoinTables(joinPart: string): Record<string, string> {
	return Object.fromEntries(
		getJoins(joinPart).map(join => [
			join.alias,
			join.table,
		]),
	);
}

export function parseSelectClause(
	selectClause: string,
	collection?: string,
): {
	select?: string[];
	exclude?: string[];
} {
	selectClause = selectClause.trim();

	if (selectClause === "*") return {};
	if (hasAggregateSelect(selectClause)) return {};

	const excludeMatch = selectClause.match(/\*\s+EXCLUDE\s+(.+)/i);
	if (excludeMatch) {
		return {
			exclude: splitOutsideQuotes(excludeMatch[1], ",")
				.filter(Boolean)
				.map(field => normalizeFieldPath(field, collection)),
		};
	}

	return {
		select: splitSelectParts(selectClause).map(part =>
			normalizeFieldPath(splitOutsideQuotes(part, " ")[0], collection),
		),
	};
}

function hasAggregateSelect(selectClause: string) {
	return splitSelectParts(selectClause).some(part =>
		/^(MIN|MAX|AVG|COUNT|SUM)\(/i.test(part),
	);
}

function parseDistinctField(columnsPart: string, collection?: string) {
	const parts = splitOutsideQuotes(columnsPart, ",");
	if (parts.length !== 1 || !parts[0])
		throw new Error("DISTINCT requires a single field");
	const token = isQuotedValue(parts[0])
		? parts[0]
		: splitOutsideQuotes(parts[0], " ")[0];
	if (!token || token === "*")
		throw new Error("DISTINCT requires a single field");
	const field = normalizeFieldPath(token, collection);
	if (!field) throw new Error("DISTINCT requires a single field");
	return field;
}

function splitSelectParts(selectClause: string) {
	return splitOutsideQuotes(selectClause, ",").filter(Boolean);
}
