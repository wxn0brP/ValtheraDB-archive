type Tree = Record<string, any>;

export interface SerializedRegExp {
	source: string;
	flags?: string;
}

const LOGICAL_OPS = new Set([
	"$and",
	"$or",
	"$not",
]);

function setKey(target: Tree, key: string, value: any) {
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		writable: true,
		configurable: true,
	});
}

function isPlainObject(value: unknown): value is Record<string, any> {
	return (
		!!value &&
		typeof value === "object" &&
		Object.getPrototypeOf(value) === Object.prototype
	);
}

export function getQuery(req: { body?: any }): any {
	const body = req?.body;
	if (body?.query !== undefined) return body.query;
	if (Array.isArray(body?.params)) return body.params[0];
	if (body?.params !== undefined) return body.params;
	return {};
}

export function serializeRegex<T>(search: T): T {
	return mapSearch(search, mapPatternsSerialize) as T;
}

export function isSerializedRegExp(value: unknown): value is SerializedRegExp {
	if (!value || typeof value !== "object") return false;

	const pattern = value as SerializedRegExp;
	if (typeof pattern.source !== "string") return false;
	if (pattern.flags === undefined) return true;

	return typeof pattern.flags === "string";
}

export function deserializeRegex<T>(search: T): T {
	return mapSearch(search, mapPatternsDeserialize) as T;
}

function mapSearch(search: any, mapPatterns: (patterns: any) => any) {
	if (!search || typeof search !== "object" || Array.isArray(search))
		return search;

	const result: Tree = {};
	for (const key of Object.keys(search)) {
		const child = search[key];
		const op = key.toLowerCase();

		if (op === "$regex") setKey(result, key, mapPatterns(child));
		else if (LOGICAL_OPS.has(op))
			setKey(result, key, mapLogical(child, mapPatterns));
		else setKey(result, key, child);
	}
	return result;
}

function mapLogical(value: any, mapPatterns: (patterns: any) => any) {
	if (Array.isArray(value))
		return value.map(item => mapSearch(item, mapPatterns));
	if (value && typeof value === "object") return mapSearch(value, mapPatterns);
	return value;
}

function mapPatternsSerialize(patterns: any) {
	if (!patterns || typeof patterns !== "object" || Array.isArray(patterns))
		return patterns;

	const result: Tree = {};
	for (const field of Object.keys(patterns)) {
		const pattern = patterns[field];
		setKey(
			result,
			field,
			pattern instanceof RegExp
				? {
						source: pattern.source,
						flags: pattern.flags,
					}
				: mapPatternsSerialize(pattern),
		);
	}
	return result;
}

function mapPatternsDeserialize(patterns: any) {
	if (!patterns || typeof patterns !== "object" || Array.isArray(patterns))
		return patterns;

	const result: Tree = {};
	for (const field of Object.keys(patterns)) {
		const pattern = patterns[field];
		setKey(
			result,
			field,
			isSerializedRegExp(pattern)
				? new RegExp(pattern.source, pattern.flags)
				: mapPatternsDeserialize(pattern),
		);
	}
	return result;
}

export function findUndefinedPaths(data: Record<string, any>) {
	const updater = data?.updater;
	if (!isPlainObject(updater)) return [];

	const undefinedPaths: string[][] = [];

	function walk(obj: Record<string, any>, path: string[]) {
		for (const [key, value] of Object.entries(obj)) {
			const nextPath = [
				...path,
				key,
			];
			if (value === undefined) undefinedPaths.push(nextPath);
			else if (isPlainObject(value)) walk(value, nextPath);
		}
	}

	walk(updater, [
		"updater",
	]);
	return undefinedPaths;
}

export function restoreUndefined(query: any, paths: string[][]) {
	if (!Array.isArray(paths) || paths.length > 1000)
		throw new Error("Invalid undefined paths");
	for (const path of paths) {
		if (
			!Array.isArray(path) ||
			path.length < 2 ||
			path.length > 16 ||
			path[0] !== "updater" ||
			path.some(
				part =>
					typeof part !== "string" ||
					!part ||
					[
						"__proto__",
						"prototype",
						"constructor",
					].includes(part),
			)
		)
			throw new Error("Invalid undefined path");
		let target: any = query;
		for (const part of path.slice(0, -1)) {
			if (
				!target ||
				typeof target !== "object" ||
				Array.isArray(target) ||
				!Object.hasOwn(target, part)
			)
				throw new Error("Invalid undefined path");
			target = target[part];
		}
		if (!target || typeof target !== "object" || Array.isArray(target))
			throw new Error("Invalid undefined path");
		target[path[path.length - 1]] = undefined;
	}
}
