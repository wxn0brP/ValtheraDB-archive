import SQLParser from "#sql";
import { describe, expect, test } from "bun:test";

const sqlParser = new SQLParser();

describe("SQL Parser - edge cases", () => {
	test("1. strips line and block comments before parsing", () => {
		const parsed = sqlParser.parse(
			"SELECT /* fields */ * FROM users -- active only\n WHERE id = 1",
		);
		expect(parsed.query.collection).toBe("users");
		expect(parsed.query.search).toEqual({
			id: 1,
		});
	});

	test("2. accepts repeated and trailing semicolons", () => {
		const parsed = sqlParser.parse("SELECT * FROM users;; ");
		expect(parsed.method).toBe("find");
		expect(parsed.query.collection).toBe("users");
	});

	test("3. reports an empty query clearly", () => {
		expect(() => sqlParser.parse("")).toThrow("Empty SQL query");
		expect(() => sqlParser.parse("   ")).toThrow("Empty SQL query");
		expect(() => sqlParser.parse(";")).toThrow("Empty SQL query");
		expect(() => sqlParser.parseAll("")).toThrow("Empty SQL query");
	});

	test("4. reports an unterminated string literal", () => {
		expect(() =>
			sqlParser.parse("SELECT * FROM users WHERE name = 'John"),
		).toThrow("Unterminated string literal");
	});

	test("5. handles SQL doubled quotes in WHERE and VALUES", () => {
		const selected = sqlParser.parse(
			"SELECT * FROM users WHERE name = 'O''Brien'",
		);
		expect(selected.query.search).toEqual({
			name: "O'Brien",
		});

		const inserted = sqlParser.parse(
			"INSERT INTO users (name) VALUES ('O''Brien')",
		);
		expect(inserted.query.data).toEqual({
			name: "O'Brien",
		});
	});

	test("6. parses TRUE and FALSE literals, keeping quoted strings", () => {
		const parsed = sqlParser.parse(
			"SELECT * FROM users WHERE active = TRUE AND deleted = FALSE AND name = 'true'",
		);
		expect(parsed.query.search).toEqual({
			active: true,
			deleted: false,
			name: "true",
		});
	});

	test("7. WHERE 0 matches nothing and WHERE 1 matches everything", () => {
		expect(sqlParser.parse("SELECT * FROM users WHERE 0").query.search).toEqual(
			{
				$or: [],
			},
		);
		expect(sqlParser.parse("SELECT * FROM users WHERE 1").query.search).toEqual(
			{},
		);
	});

	test("8. splits SET assignments only outside quotes and on the first equals sign", () => {
		const parsed = sqlParser.parse(
			`UPDATE users SET name = 'a, b', json = '{"a":1}' WHERE id = 1`,
		);
		expect(parsed.query.updater).toEqual({
			name: "a, b",
			json: '{"a":1}',
		});
	});

	test("9. parseAll splits statements on semicolons outside quotes", () => {
		const parsed = sqlParser.parseAll(
			"INSERT INTO users (name) VALUES ('a; b');SELECT * FROM users;",
		);
		expect(parsed).toHaveLength(2);
		expect(parsed[0].method).toBe("add");
		expect(parsed[0].query.data).toEqual({
			name: "a; b",
		});
		expect(parsed[1].method).toBe("find");
	});

	test("10. parse rejects multiple statements with a hint about parseAll", () => {
		expect(() => sqlParser.parse("SELECT * FROM a; SELECT * FROM b")).toThrow(
			"use parseAll()",
		);
	});
});
