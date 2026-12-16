import SQLParser from "#sql";
import { describe, expect, test } from "bun:test";

const sqlParser = new SQLParser();

describe("SQL Parser - INSERT", () => {
	test("1. should parse a simple INSERT query", () => {
		const query =
			"INSERT INTO users (name, email) VALUES ('John', 'john@example.com')";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add"); // INSERT maps to "add" method
		expect(parsedQuery.query.collection).toBe("users"); // collection name
		expect(parsedQuery.query.data).toEqual({
			name: "John",
			email: "john@example.com",
		}); // data
	});

	test("2. should parse INSERT with numeric values", () => {
		const query =
			"INSERT INTO products (id, name, price) VALUES (1, 'Laptop', 999.99)";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add");
		expect(parsedQuery.query.collection).toBe("products"); // collection name
		expect(parsedQuery.query.data).toEqual({
			id: 1,
			name: "Laptop",
			price: 999.99,
		}); // data with numeric values
	});

	test("3. should parse INSERT with mixed data types", () => {
		const query =
			"INSERT INTO users (id, name, active, score) VALUES (1, 'Jane', true, 95.5)";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add");
		expect(parsedQuery.query.collection).toBe("users"); // collection name
		expect(parsedQuery.query.data).toEqual({
			id: 1,
			name: "Jane",
			active: true,
			score: 95.5,
		});
	});

	test("4. should handle INSERT with quoted values containing commas", () => {
		const query = `INSERT INTO posts (title, content) VALUES ('Hello, World!', 'This is a post, with commas.')`;
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add");
		expect(parsedQuery.query.collection).toBe("posts"); // collection name
		expect(parsedQuery.query.data).toEqual({
			title: "Hello, World!",
			content: "This is a post, with commas.",
		});
	});

	test("5. should throw error for mismatched columns and values", () => {
		const query = "INSERT INTO users (name, email) VALUES ('John')"; // missing value

		expect(() => {
			sqlParser.parse(query);
		}).toThrow("Number of columns and values does not match");
	});

	test("6. should throw error for invalid INSERT syntax", () => {
		const query = "INSERT users (name) VALUES ('John')"; // missing INTO

		expect(() => {
			sqlParser.parse(query);
		}).toThrow("Invalid INSERT syntax");
	});

	test("7. should handle INSERT with double quotes", () => {
		const query =
			'INSERT INTO users (name, email) VALUES ("Jane", "jane@example.com")';
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add");
		expect(parsedQuery.query.collection).toBe("users"); // collection name
		expect(parsedQuery.query.data).toEqual({
			name: "Jane",
			email: "jane@example.com",
		});
	});

	test("8. should handle INSERT with mixed quote types", () => {
		const query = `INSERT INTO users (name, email, description) VALUES ("Jane", 'jane@example.com', "User, with 'special' chars")`;
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add");
		expect(parsedQuery.query.collection).toBe("users"); // collection name
		expect(parsedQuery.query.data).toEqual({
			name: "Jane",
			email: "jane@example.com",
			description: "User, with 'special' chars",
		});
	});

	test("9. should handle INSERT with () in values", () => {
		const query =
			"INSERT INTO users (name, price) VALUES ('John (VIP)', 99.99)";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("add");
		expect(parsedQuery.query.collection).toBe("users"); // collection name
		expect(parsedQuery.query.data).toEqual({
			name: "John (VIP)",
			price: 99.99,
		});
	});

	test("10. should parse multi-row INSERT as bulkAdd", () => {
		const query =
			"INSERT INTO users (name, age) VALUES ('A', 1), ('B', 2), ('C', 3)";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("bulkAdd");
		expect(parsedQuery.query.collection).toBe("users");
		expect(parsedQuery.query.datas).toEqual([
			{
				name: "A",
				age: 1,
			},
			{
				name: "B",
				age: 2,
			},
			{
				name: "C",
				age: 3,
			},
		]);
	});

	test("11. should parse INSERT ... ON DUPLICATE KEY UPDATE as updateOneOrAdd", () => {
		const query =
			"INSERT INTO users (name, age) VALUES ('A', 1) ON DUPLICATE KEY UPDATE age = 2";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("updateOneOrAdd");
		expect(parsedQuery.query.collection).toBe("users");
		expect(parsedQuery.query.search).toEqual({
			name: "A",
			age: 1,
		});
		expect(parsedQuery.query.updater).toEqual({
			age: 2,
		});
		expect(parsedQuery.query.add_arg).toEqual({
			name: "A",
			age: 1,
		});
	});

	test("12. should parse INSERT ... ON DUPLICATE KEY DELETE as toggleOne", () => {
		const query =
			"INSERT INTO users (name, age) VALUES ('A', 1) ON DUPLICATE KEY DELETE";
		const parsedQuery = sqlParser.parse(query);

		expect(parsedQuery).toBeDefined();
		expect(parsedQuery.method).toBe("toggleOne");
		expect(parsedQuery.query.collection).toBe("users");
		expect(parsedQuery.query.search).toEqual({
			name: "A",
			age: 1,
		});
		expect(parsedQuery.query.data).toEqual({
			name: "A",
			age: 1,
		});
	});

	test("13. should throw for multi-row INSERT with ON DUPLICATE KEY", () => {
		expect(() =>
			sqlParser.parse(
				"INSERT INTO users (a, b) VALUES (1, 2), (3, 4) ON DUPLICATE KEY UPDATE a = 1",
			),
		).toThrow("ON DUPLICATE KEY requires exactly one row");
	});
});
