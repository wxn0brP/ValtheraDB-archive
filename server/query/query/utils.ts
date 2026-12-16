import { ValtheraDbParsers } from "@wxn0brp/db-string-query";
import { Opts, ValtheraParser } from "@wxn0brp/db-string-query/types";
import { dataCenter } from "../../init/initDataBases";

export const ValtheraParsers: Record<string, ValtheraParser> = {};
for (const [name, parser] of Object.entries(ValtheraDbParsers)) {
	ValtheraParsers[name] = new parser();
}

export function getDb(name: string) {
	return dataCenter[name];
}

export function getAccessCfg(body: any, dbName: string): Record<string, any> {
	if (
		body?.accessCfg &&
		typeof body.accessCfg === "object" &&
		!Array.isArray(body.accessCfg)
	)
		return body.accessCfg;
	return {
		[dbName]: dbName,
	};
}

export function getParserOpts(
	body: any,
	dbName: string,
	accessCfg: Record<string, any>,
): Opts {
	return {
		defaultDbKey: body?.defaultDbKey || Object.keys(accessCfg)[0] || dbName,
		tableDbMap: body?.tableDbMap,
	};
}

export function findMatchingString(
	query: string,
	options: string[],
): string | null {
	const lowerQuery = query.toLowerCase();
	const matches = options.filter(opt => opt.toLowerCase().includes(lowerQuery));
	if (matches.length === 1) return matches[0];
	if (matches.length === 0) return null;
	return null;
}

export function getParser(parserType: string) {
	const parser = ValtheraParsers[parserType];
	if (parser) return parser;

	const parserName = findMatchingString(
		parserType,
		Object.keys(ValtheraParsers),
	);
	if (parserName) return ValtheraParsers[parserName];

	return null;
}
