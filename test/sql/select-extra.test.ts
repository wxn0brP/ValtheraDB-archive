import SQLParser from "#sql";
import { describe, expect, test } from "bun:test";

const sqlParser = new SQLParser();

describe("SQL Parser - extended SELECT", () => {
	test("1. SUM maps to dbFindOpts.sum", () => {
		const parsed = sqlParser.parse("SELECT SUM(price) AS total FROM orders");
		expect(parsed.query.findOpts).toEqual({});
		expect(parsed.query.dbFindOpts).toEqual({
			sum: {
				total: "price",
			},
		});
	});

	test("1b. SUM derives an alias when none is given", () => {
		const parsed = sqlParser.parse("SELECT SUM(price) FROM orders");
		expect(parsed.query.dbFindOpts).toEqual({
			sum: {
				sum_price: "price",
			},
		});
	});

	test("2. ORDER BY accepts multiple fields", () => {
		const parsed = sqlParser.parse(
			"SELECT * FROM users ORDER BY name ASC, age DESC",
		);
		expect(parsed.query.dbFindOpts).toEqual({
			sortBy: [
				{
					field: "name",
					asc: true,
				},
				{
					field: "age",
					asc: false,
				},
			],
		});
	});

	test("2b. single ORDER BY keeps the scalar sortBy form", () => {
		const parsed = sqlParser.parse("SELECT * FROM users ORDER BY age DESC");
		expect(parsed.query.dbFindOpts).toEqual({
			sortBy: "age",
			sortAsc: false,
		});
	});

	test("3. DISTINCT maps to dbFindOpts.distinct", () => {
		const parsed = sqlParser.parse("SELECT DISTINCT city FROM users");
		expect(parsed.query.findOpts).toEqual({
			select: [
				"city",
			],
		});
		expect(parsed.query.dbFindOpts).toEqual({
			distinct: "city",
		});
	});

	test("3b. DISTINCT ignores an AS alias", () => {
		const parsed = sqlParser.parse(
			"SELECT DISTINCT users.city AS city FROM users",
		);
		expect(parsed.query.dbFindOpts).toEqual({
			distinct: "city",
		});
	});

	test("3c. DISTINCT requires a single field", () => {
		expect(() => sqlParser.parse("SELECT DISTINCT * FROM users")).toThrow(
			"DISTINCT requires a single field",
		);
		expect(() => sqlParser.parse("SELECT DISTINCT a, b FROM users")).toThrow(
			"DISTINCT requires a single field",
		);
	});

	test("4. LIMIT accepts the MariaDB offset, count form", () => {
		const parsed = sqlParser.parse("SELECT * FROM users LIMIT 20, 10");
		expect(parsed.query.dbFindOpts).toEqual({
			limit: 10,
			offset: 20,
		});
	});

	test("4b. invalid LIMIT forms still throw", () => {
		expect(() => sqlParser.parse("SELECT * FROM users LIMIT 1, a")).toThrow(
			"Invalid LIMIT value",
		);
	});
});
