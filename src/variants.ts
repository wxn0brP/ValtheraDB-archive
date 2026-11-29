import type { VariantId, VariantSpec } from "./types";

export const VARIANTS: Record<VariantId, VariantSpec> = {
	a: {
		id: "a",
		kind: "storage",
		keyword: "vdb-adapter",
		label: "A - CustomFileCpu, implement read/write only",
		description: "Whole-file storage, CRUD provided by CustomFileCpu.",
	},
	b: {
		id: "b",
		kind: "storage",
		keyword: "vdb-adapter",
		label: "B - AdapterBase + custom FileCpu",
		description: "Custom file format via the FileCpu interface.",
	},
	c: {
		id: "c",
		kind: "storage",
		keyword: "vdb-adapter",
		label: "C - AdapterBase, full CRUD (SQL/NoSQL/API)",
		description: "Translate every operation to an external backend.",
	},
	d: {
		id: "d",
		kind: "spec",
		keyword: "vdb-spec",
		label: "D - specialized adapter with partial CRUD",
		description: "Non-document data model with declared partial coverage.",
	},
};

export const VARIANT_LIST = Object.values(VARIANTS);

export function isVariantId(value: string): value is VariantId {
	return Object.hasOwn(VARIANTS, value);
}

export function variant(id: VariantId): VariantSpec {
	const spec = VARIANTS[id];
	if (!spec) throw new Error(`Unknown variant "${id}"`);
	return spec;
}
