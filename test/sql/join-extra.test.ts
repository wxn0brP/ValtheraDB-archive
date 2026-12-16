import SQLParser from "#sql";
import { describe, expect, test } from "bun:test";

const sqlParser = new SQLParser();
const opts = {
	defaultDbKey: "db",
};

describe("SQL Parser - extended JOIN", () => {
	test("1. LEFT JOIN with AS alias resolves the real table path", () => {
		const parsed = sqlParser.parse(
			"SELECT posts.*, u.name FROM posts LEFT JOIN users AS u ON posts.userId = u.id WHERE posts.id = 1",
			opts,
		);
		expect(parsed.method).toBe("relation-find");
		expect(parsed.relation?.[2]).toEqual({
			u: {
				type: "1n",
				path: [
					"db",
					"users",
				],
				pk: "userId",
				fk: "id",
				as: "u",
			},
		});
	});

	test("2. INNER, RIGHT and CROSS JOIN are accepted", () => {
		for (const type of [
			"INNER",
			"RIGHT",
			"CROSS",
		]) {
			const parsed = sqlParser.parse(
				`SELECT posts.*, users.name FROM posts ${type} JOIN users ON posts.userId = users.id`,
				opts,
			);
			expect(parsed.method).toBe("relation-find");
			expect(parsed.relation?.[2]).toHaveProperty("users");
		}
	});

	test("3. multiple ON equalities are parsed", () => {
		const parsed = sqlParser.parse(
			"SELECT posts.*, users.name FROM posts JOIN users ON posts.userId = users.id AND posts.orgId = users.orgId",
			opts,
		);
		expect(parsed.relation?.[2]).toEqual({
			users: {
				type: "1n",
				path: [
					"db",
					"users",
				],
				pk: "userId",
				fk: "id",
				as: "users",
			},
		});
	});

	test("4. tableDbMap still wins for aliased tables", () => {
		const parsed = sqlParser.parse(
			"SELECT posts.*, u.name FROM posts LEFT JOIN users u ON posts.userId = u.id",
			{
				defaultDbKey: "db",
				tableDbMap: {
					users: "userDb",
				},
			},
		);
		expect(parsed.relation?.[2]).toMatchObject({
			u: {
				path: [
					"userDb",
					"users",
				],
			},
		});
	});
});
