import SQLParser from "#sql";
import { describe, expect, test } from "bun:test";

const sqlParser = new SQLParser();

describe("SQL Parser - extended INSERT and UPDATE", () => {
	test("1. self-referencing arithmetic maps to $inc and $dec", () => {
		const incremented = sqlParser.parse(
			"UPDATE counters SET count = count + 1 WHERE id = 1",
		);
		expect(incremented.query.updater).toEqual({
			$inc: {
				count: 1,
			},
		});

		const decremented = sqlParser.parse(
			"UPDATE counters SET count = count - 2 WHERE id = 1",
		);
		expect(decremented.query.updater).toEqual({
			$dec: {
				count: 2,
			},
		});
	});

	test("2. arithmetic operators mix with plain assignments", () => {
		const parsed = sqlParser.parse(
			"UPDATE users SET name = 'John', score = score + 10 WHERE id = 1",
		);
		expect(parsed.query.updater).toEqual({
			name: "John",
			$inc: {
				score: 10,
			},
		});
	});

	test("3. INSERT SET maps to add", () => {
		const parsed = sqlParser.parse(
			"INSERT INTO users SET name = 'John', age = 30",
		);
		expect(parsed.method).toBe("add");
		expect(parsed.query.data).toEqual({
			name: "John",
			age: 30,
		});
	});

	test("4. ON CONFLICT DO UPDATE maps to updateOneOrAdd", () => {
		const parsed = sqlParser.parse(
			"INSERT INTO users (name, age) VALUES ('A', 1) ON CONFLICT (name) DO UPDATE SET age = age + 2",
		);
		expect(parsed.method).toBe("updateOneOrAdd");
		expect(parsed.query.search).toEqual({
			name: "A",
			age: 1,
		});
		expect(parsed.query.updater).toEqual({
			$inc: {
				age: 2,
			},
		});
		expect(parsed.query.add_arg).toEqual({
			name: "A",
			age: 1,
		});
	});

	test("5. ON CONFLICT DO NOTHING is rejected explicitly", () => {
		expect(() =>
			sqlParser.parse(
				"INSERT INTO users (name) VALUES ('A') ON CONFLICT (name) DO NOTHING",
			),
		).toThrow("ON CONFLICT DO NOTHING is not supported");
	});
});
