import {
	COLLECTION_SRC,
	assertSafeFieldPath,
	parseLiteral,
	parseReturn,
	parseSet,
	parseUpdateSet,
	removeQuotes,
	stripIdentQuotes,
} from "#sql/utils";

export function handleInsert(query: string) {
	const setMatch = query.match(
		new RegExp(`^INSERT\\s+INTO\\s+(${COLLECTION_SRC})\\s+SET\\s+(.+)$`, "i"),
	);
	if (setMatch) {
		return parseReturn("add", stripIdentQuotes(setMatch[1]), {
			data: parseSet(setMatch[2]),
		});
	}

	const match = query.match(
		/INSERT INTO\s+((?:`[^`]+`|"[^"]+"|\w+(?:\.\w+)*))\s*\(\s*([^)]+)\s*\)\s*VALUES\s*(.+)$/i,
	);
	if (!match) throw new Error("Invalid INSERT syntax");
	const collection = removeQuotes(match[1]);
	const keys = match[2].split(/\s*,\s*/);
	for (const key of keys)
		assertSafeFieldPath(removeQuotes(key), "INSERT column");
	let rest = match[3].trim();

	let onDuplicateUpdate: string | null = null;
	let onDuplicateDelete = false;
	const conflictMatch = rest.match(
		/\s+ON\s+CONFLICT(?:\s*\(([^)]*)\))?\s+DO\s+(UPDATE\s+.+|NOTHING)\s*$/i,
	);
	if (conflictMatch) {
		if (/^NOTHING$/i.test(conflictMatch[2]))
			throw new Error("ON CONFLICT DO NOTHING is not supported by ValtheraDB");
		rest = rest.substring(0, conflictMatch.index).trim();
		onDuplicateUpdate = conflictMatch[2]
			.replace(/^UPDATE\s+SET\s+/i, "")
			.replace(/^UPDATE\s+/i, "")
			.trim();
	}

	const dupMatch = rest.match(
		/\s+ON\s+DUPLICATE\s+KEY\s+(UPDATE\s+.+|DELETE)\s*$/i,
	);
	if (dupMatch) {
		const dupPart = dupMatch[1].trim();
		rest = rest.substring(0, dupMatch.index).trim();
		if (/^UPDATE\s+/i.test(dupPart)) {
			onDuplicateUpdate = dupPart.replace(/^UPDATE\s+/i, "").trim();
		} else if (/^DELETE$/i.test(dupPart)) {
			onDuplicateDelete = true;
		} else {
			throw new Error("Invalid ON DUPLICATE KEY clause");
		}
	}

	const tuples = parseValueTuples(rest);
	for (const values of tuples) {
		if (keys.length !== values.length)
			throw new Error("Number of columns and values does not match");
	}

	const makeData = (values: Array<string | null>) =>
		Object.fromEntries(
			keys.map((k, i) => [
				removeQuotes(k),
				parseLiteral(values[i]),
			]),
		);

	if (onDuplicateUpdate !== null) {
		if (tuples.length !== 1)
			throw new Error("ON DUPLICATE KEY requires exactly one row");
		const data = makeData(tuples[0]);
		return parseReturn("updateOneOrAdd", collection, {
			search: data,
			updater: parseUpdateSet(onDuplicateUpdate),
			add_arg: data,
		});
	}

	if (onDuplicateDelete) {
		if (tuples.length !== 1)
			throw new Error("ON DUPLICATE KEY requires exactly one row");
		const data = makeData(tuples[0]);
		return parseReturn("toggleOne", collection, {
			search: data,
			data,
		});
	}

	if (tuples.length === 1) {
		return parseReturn("add", collection, {
			data: makeData(tuples[0]),
		});
	}

	return parseReturn("bulkAdd", collection, {
		datas: tuples.map(makeData),
	});
}

function parseValueTuples(str: string): Array<Array<string | null>> {
	const tuples: Array<Array<string | null>> = [];
	let depth = 0;
	let inSingle = false;
	let inDouble = false;
	let current = "";

	for (let i = 0; i < str.length; i++) {
		const char = str[i];
		if (char === "'" && !inDouble) {
			inSingle = !inSingle;
			current += char;
		} else if (char === '"' && !inSingle) {
			inDouble = !inDouble;
			current += char;
		} else if (!inSingle && !inDouble) {
			if (char === "(") {
				depth++;
				current += char;
			} else if (char === ")") {
				depth--;
				current += char;
			} else if (char === "," && depth === 0) {
				tuples.push(parseTuple(current));
				current = "";
			} else {
				current += char;
			}
		} else {
			current += char;
		}
	}
	if (current.trim()) tuples.push(parseTuple(current));
	return tuples;
}

function parseTuple(str: string) {
	const inner = str.trim().replace(/^\(/, "").replace(/\)$/, "");
	const tokens: string[] = [];
	let current = "";
	let inSingle = false;
	let inDouble = false;

	for (let i = 0; i < inner.length; i++) {
		const char = inner[i];
		if (char === "'" && !inDouble) {
			inSingle = !inSingle;
			current += char;
		} else if (char === '"' && !inSingle) {
			inDouble = !inDouble;
			current += char;
		} else if (char === "," && !inSingle && !inDouble) {
			tokens.push(current);
			current = "";
		} else {
			current += char;
		}
	}
	tokens.push(current);

	return tokens.map(v => v.trim());
}
