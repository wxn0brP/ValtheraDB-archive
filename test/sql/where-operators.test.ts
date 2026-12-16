import SQLParser from "#sql";
import { describe, expect, test } from "bun:test";

const sqlParser = new SQLParser();

const searchOf = (where: string) =>
	sqlParser.parse(`SELECT * FROM users WHERE ${where}`).query.search;

describe("SQL Parser - WHERE operators backed by ValtheraDB", () => {
	test("1. NOT before a condition", () => {
		expect(searchOf("NOT active = 1")).toEqual({
			$not: {
				active: 1,
			},
		});
	});

	test("1b. NOT before a parenthesised group", () => {
		expect(searchOf("NOT (a = 1 OR b = 2)")).toEqual({
			$not: {
				$or: [
					{
						a: 1,
					},
					{
						b: 2,
					},
				],
			},
		});
	});

	test("2. EXISTS and NOT EXISTS", () => {
		expect(searchOf("email EXISTS")).toEqual({
			$exists: {
				email: true,
			},
		});
		expect(searchOf("email NOT EXISTS")).toEqual({
			$exists: {
				email: false,
			},
		});
		expect(searchOf("NOT EXISTS email")).toEqual({
			$exists: {
				email: false,
			},
		});
	});

	test("3. IS TYPE and IS NOT TYPE", () => {
		expect(searchOf("age IS TYPE number")).toEqual({
			$type: {
				age: "number",
			},
		});
		expect(searchOf("age IS NOT TYPE 'string'")).toEqual({
			$not: {
				$type: {
					age: "string",
				},
			},
		});
		expect(() => searchOf("age IS TYPE invalid")).toThrow("Invalid type");
	});

	test("4. ALL maps to $arrIncAll and NOT ALL to its negation", () => {
		expect(searchOf("tags ALL (1, 2)")).toEqual({
			$arrIncAll: {
				tags: [
					1,
					2,
				],
			},
		});
		expect(searchOf("tags NOT ALL (1, 2)")).toEqual({
			$not: {
				$arrIncAll: {
					tags: [
						1,
						2,
					],
				},
			},
		});
	});

	test("5. SIZE maps to $size", () => {
		expect(searchOf("tags SIZE 3")).toEqual({
			$size: {
				tags: 3,
			},
		});
		expect(() => searchOf("tags SIZE 'three'")).toThrow(
			"SIZE expects a number",
		);
	});

	test("6. prefix and suffix LIKE use dedicated core string operators", () => {
		expect(searchOf("name LIKE 'Jo%'")).toEqual({
			$startsWith: {
				name: "Jo",
			},
		});
		expect(searchOf("name LIKE '%hn'")).toEqual({
			$endsWith: {
				name: "hn",
			},
		});
		expect(searchOf("name ILIKE 'jo%'")).toEqual({
			$iStartsWith: {
				name: "jo",
			},
		});
		expect(searchOf("name NOT LIKE 'Jo%'")).toEqual({
			$not: {
				$startsWith: {
					name: "Jo",
				},
			},
		});
	});

	test("7. LIKE with wildcards on both sides still uses a regex", () => {
		expect(searchOf("name LIKE '%John%'")).toEqual({
			$regex: {
				name: /^.*John.*$/,
			},
		});
	});
});
