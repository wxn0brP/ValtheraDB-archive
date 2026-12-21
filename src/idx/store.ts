import { compareSafe } from "@wxn0brp/db-core/utils/compare";
import { readFile, rename, unlink, writeFile } from "fs/promises";
import { join } from "path";

export type IndexValue = string | number | boolean | null | Date;

export interface RangeQuery {
	eq?: unknown[];
	gt?: unknown;
	gte?: unknown;
	lt?: unknown;
	lte?: unknown;
}

const RANGE_OPERATORS: [
	string,
	"gt" | "gte" | "lt" | "lte",
][] = [
	[
		"$gt",
		"gt",
	],
	[
		"$gte",
		"gte",
	],
	[
		"$lt",
		"lt",
	],
	[
		"$lte",
		"lte",
	],
];

const MAGIC = "IDX2";
const VERSION = 2;

const TYPE_STRING = 0;
const TYPE_NUMBER = 1;
const TYPE_BOOLEAN = 2;
const TYPE_DATE = 3;
const TYPE_NULL = 4;

function isIndexable(value: unknown): value is IndexValue {
	return (
		value === null ||
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean" ||
		value instanceof Date
	);
}

export function encodeValue(value: IndexValue): string {
	if (value === null) return "z";
	if (value instanceof Date) return `d${value.getTime()}`;
	if (typeof value === "number") return `n${value}`;
	if (typeof value === "boolean") return `b${value ? 1 : 0}`;
	return `s${value}`;
}

export function getIndexConditions(
	search: Record<string, any>,
	key: string,
): RangeQuery[] {
	const conditions: RangeQuery[] = [];
	const direct = search[key];
	if (isIndexable(direct))
		conditions.push({
			eq: [
				direct,
			],
		});

	for (const [operator, field] of RANGE_OPERATORS) {
		const group = search[operator];
		if (!group || typeof group !== "object") continue;
		const value = group[key];
		if (isIndexable(value))
			conditions.push({
				[field]: value,
			});
	}

	const between = search.$between?.[key];
	if (
		Array.isArray(between) &&
		between.length === 2 &&
		isIndexable(between[0]) &&
		isIndexable(between[1])
	) {
		conditions.push({
			gte: between[0],
			lte: between[1],
		});
	}

	const inValues = search.$in?.[key];
	if (
		Array.isArray(inValues) &&
		inValues.length > 0 &&
		inValues.every(isIndexable)
	) {
		conditions.push({
			eq: inValues,
		});
	}

	return conditions;
}

interface Group {
	value: IndexValue;
	files: Map<number, number>;
}

interface FieldIndex {
	groups: Map<string, Group>;
	byFile: Map<number, Map<string, IndexValue>>;
	dirty: boolean;
	loaded: boolean;
	exists: boolean;
	sorted:
		| {
				value: IndexValue;
				key: string;
		  }[]
		| null;
}

function emptyIndex(): FieldIndex {
	return {
		groups: new Map(),
		byFile: new Map(),
		dirty: false,
		loaded: true,
		exists: false,
		sorted: null,
	};
}

function encodeGroup(group: Group): Buffer[] {
	const parts: Buffer[] = [];
	const value = group.value;

	if (typeof value === "string") {
		const data = Buffer.from(value, "utf8");
		const head = Buffer.alloc(7);
		head.writeUInt8(TYPE_STRING, 0);
		head.writeUInt16LE(data.length, 1);
		parts.push(head, data);
	} else if (typeof value === "number") {
		const head = Buffer.alloc(7);
		head.writeUInt8(TYPE_NUMBER, 0);
		head.writeUInt16LE(8, 1);
		const data = Buffer.alloc(8);
		data.writeDoubleLE(value, 0);
		parts.push(head, data);
	} else if (typeof value === "boolean") {
		const head = Buffer.alloc(7);
		head.writeUInt8(TYPE_BOOLEAN, 0);
		head.writeUInt16LE(1, 1);
		const data = Buffer.alloc(1);
		data.writeUInt8(value ? 1 : 0, 0);
		parts.push(head, data);
	} else if (value instanceof Date) {
		const head = Buffer.alloc(7);
		head.writeUInt8(TYPE_DATE, 0);
		head.writeUInt16LE(8, 1);
		const data = Buffer.alloc(8);
		data.writeDoubleLE(value.getTime(), 0);
		parts.push(head, data);
	} else {
		const head = Buffer.alloc(7);
		head.writeUInt8(TYPE_NULL, 0);
		head.writeUInt16LE(0, 1);
		parts.push(head);
	}

	return parts;
}

function serialize(index: FieldIndex): Buffer {
	let count = 0;
	for (const group of index.groups.values()) count += group.files.size;

	const chunks: Buffer[] = [];
	const header = Buffer.alloc(9);
	header.write(MAGIC, 0, 4, "ascii");
	header.writeUInt8(VERSION, 4);
	header.writeUInt32LE(count, 5);
	chunks.push(header);

	for (const group of index.groups.values()) {
		for (const [file, weight] of group.files) {
			chunks.push(...encodeGroup(group));
			const tail = Buffer.alloc(8);
			tail.writeUInt32LE(weight, 0);
			tail.writeUInt32LE(file, 4);
			chunks.push(tail);
		}
	}

	return Buffer.concat(chunks);
}

function deserialize(buf: Buffer): FieldIndex {
	const index = emptyIndex();
	index.exists = true;

	if (
		buf.length < 9 ||
		buf.toString("ascii", 0, 4) !== MAGIC ||
		buf.readUInt8(4) !== VERSION
	)
		return index;

	const count = buf.readUInt32LE(5);
	let offset = 9;

	for (let i = 0; i < count; i++) {
		if (offset + 7 > buf.length) break;
		const type = buf.readUInt8(offset);
		const len = buf.readUInt16LE(offset + 1);
		offset += 7;
		if (offset + len > buf.length) break;

		let value: IndexValue;
		if (type === TYPE_STRING)
			value = buf.toString("utf8", offset, offset + len);
		else if (type === TYPE_NUMBER) value = buf.readDoubleLE(offset);
		else if (type === TYPE_BOOLEAN) value = buf.readUInt8(offset) !== 0;
		else if (type === TYPE_DATE) value = new Date(buf.readDoubleLE(offset));
		else value = null;
		offset += len;

		if (offset + 8 > buf.length) break;
		const weight = buf.readUInt32LE(offset);
		const file = buf.readUInt32LE(offset + 4);
		offset += 8;

		const key = encodeValue(value);
		let group = index.groups.get(key);
		if (!group) {
			group = {
				value,
				files: new Map(),
			};
			index.groups.set(key, group);
		}
		group.files.set(file, weight);

		let fileGroups = index.byFile.get(file);
		if (!fileGroups) {
			fileGroups = new Map();
			index.byFile.set(file, fileGroups);
		}
		fileGroups.set(key, value);
	}

	return index;
}

function matches(value: IndexValue, condition: RangeQuery): boolean {
	if (condition.eq && !condition.eq.some(item => value === item)) return false;

	const comparable = (other: unknown) =>
		other != null && value != null && typeof other === typeof value;

	if (
		condition.gt !== undefined &&
		!(comparable(condition.gt) && compareSafe(value, condition.gt) > 0)
	)
		return false;
	if (
		condition.gte !== undefined &&
		!(comparable(condition.gte) && compareSafe(value, condition.gte) >= 0)
	)
		return false;
	if (
		condition.lt !== undefined &&
		!(comparable(condition.lt) && compareSafe(value, condition.lt) < 0)
	)
		return false;
	if (
		condition.lte !== undefined &&
		!(comparable(condition.lte) && compareSafe(value, condition.lte) <= 0)
	)
		return false;

	return true;
}

export class IndexStore {
	private indexes = new Map<string, FieldIndex>();

	constructor(private folder: string) {}

	private name(collection: string, field: string) {
		return `${collection}\u0000${field}`;
	}

	private path(collection: string, field: string) {
		return join(this.folder, collection, `${field}.idx2`);
	}

	async get(collection: string, field: string): Promise<FieldIndex> {
		const name = this.name(collection, field);
		let index = this.indexes.get(name);
		if (index) return index;

		index = emptyIndex();
		const path = this.path(collection, field);
		try {
			const buf = await readFile(path);
			index = deserialize(buf);
		} catch {
			index.exists = false;
		}
		index.loaded = true;
		this.indexes.set(name, index);
		return index;
	}

	has(collection: string, field: string): boolean {
		return this.indexes.get(this.name(collection, field))?.exists === true;
	}

	addDocs(
		index: FieldIndex,
		keys: string[],
		docs: Record<string, any>[],
		file: number,
	) {
		let fileGroups = index.byFile.get(file);
		if (!fileGroups) {
			fileGroups = new Map();
			index.byFile.set(file, fileGroups);
		}

		for (const doc of docs) {
			for (const key of keys) {
				const value = doc[key];
				if (!isIndexable(value)) continue;
				const encoded = encodeValue(value);
				let group = index.groups.get(encoded);
				if (!group) {
					group = {
						value,
						files: new Map(),
					};
					index.groups.set(encoded, group);
				}
				group.files.set(file, (group.files.get(file) ?? 0) + 1);
				fileGroups.set(encoded, value);
			}
		}

		index.dirty = true;
		index.sorted = null;
		if (index.groups.size > 0) index.exists = true;
	}

	removeDocs(
		index: FieldIndex,
		keys: string[],
		docs: Record<string, any>[],
		file: number,
	) {
		const fileGroups = index.byFile.get(file);
		if (!fileGroups) return;

		for (const doc of docs) {
			for (const key of keys) {
				const value = doc[key];
				if (!isIndexable(value)) continue;
				const encoded = encodeValue(value);
				const group = index.groups.get(encoded);
				if (!group) continue;
				const weight = group.files.get(file) ?? 0;
				if (weight <= 1) group.files.delete(file);
				else group.files.set(file, weight - 1);
				if (group.files.size === 0) index.groups.delete(encoded);
				fileGroups.delete(encoded);
			}
		}

		index.dirty = true;
		index.sorted = null;
	}

	clearFile(index: FieldIndex, file: number) {
		const fileGroups = index.byFile.get(file);
		if (!fileGroups) return;

		for (const encoded of fileGroups.keys()) {
			const group = index.groups.get(encoded);
			if (!group) continue;
			group.files.delete(file);
			if (group.files.size === 0) index.groups.delete(encoded);
		}
		index.byFile.delete(file);
		index.dirty = true;
		index.sorted = null;
	}

	range(index: FieldIndex, condition: RangeQuery): Set<number> | null {
		if (!index.exists) return null;
		const files = new Set<number>();

		if (condition.eq) {
			for (const value of condition.eq) {
				if (!isIndexable(value)) continue;
				const group = index.groups.get(encodeValue(value as IndexValue));
				if (!group) continue;
				for (const file of group.files.keys()) files.add(file);
			}
			return files;
		}

		if (!index.sorted) {
			index.sorted = [
				...index.groups,
			]
				.map(([key, group]) => ({
					key,
					value: group.value,
				}))
				.sort((a, b) => compareSafe(a.value, b.value));
		}

		for (const { key, value } of index.sorted) {
			if (!matches(value, condition)) continue;
			const group = index.groups.get(key);
			if (!group) continue;
			for (const file of group.files.keys()) files.add(file);
		}
		return files;
	}

	async flush() {
		for (const [name, index] of this.indexes) {
			if (!index.dirty) continue;
			const [collection, field] = name.split("\u0000");
			const path = this.path(collection, field);
			const tmp = `${path}.tmp`;

			try {
				await writeFile(tmp, serialize(index));
				await rename(tmp, path);
				index.dirty = false;
				index.exists = true;
			} catch {
				await unlink(tmp).catch(() => {});
			}
		}
	}

	async close() {
		await this.flush();
		this.indexes.clear();
	}
}
