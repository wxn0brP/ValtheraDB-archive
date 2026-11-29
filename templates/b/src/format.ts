import type { Data } from "@wxn0brp/db-core/types/data";

export function stringify(data: Data[]): string {
	return data.map(record => JSON.stringify(record)).join("\n");
}

export function parse(raw: string): Data[] {
	return raw
		.split("\n")
		.map(line => line.trim())
		.filter(Boolean)
		.map(line => JSON.parse(line));
}
