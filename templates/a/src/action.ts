import { CustomAdapterBase } from "@wxn0brp/db-core/base/customAdapter";
import {
	CustomFileCpu,
	pathRepair,
} from "@wxn0brp/db-core/base/customFileCpu";
import { AdapterError, AdapterInitError } from "@wxn0brp/db-core/errors";
import type { Data } from "@wxn0brp/db-core/types/data";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ___pascal___Opts } from "./types";
import { version } from "./version";

function isMissingFile(err: unknown) {
	return (err as { code?: string })?.code === "ENOENT";
}

export class DbStorage___pascal___ extends CustomAdapterBase {
	version = version;

	constructor(public opts: ___pascal___Opts = {}) {
		super();
		this.fileCpu = new CustomFileCpu(
			this.read.bind(this),
			this.write.bind(this),
		);
	}

	get folder() {
		return this.opts.folder ?? "./___name___-data";
	}

	async init() {
		try {
			await mkdir(this.folder, {
				recursive: true,
			});
		} catch (err) {
			throw new AdapterInitError(err, {
				folder: this.folder,
			});
		}
	}

	_path(collection: string) {
		return join(this.folder, `${pathRepair(collection)}.json`);
	}

	async read(collection: string): Promise<Data[]> {
		try {
			const raw = await readFile(this._path(collection), "utf-8");
			return JSON.parse(raw);
		} catch (err) {
			if (isMissingFile(err)) return [];
			throw new AdapterError(err, {
				collection,
				path: this._path(collection),
			});
		}
	}

	async write(collection: string, data: Data[]): Promise<void> {
		await writeFile(this._path(collection), JSON.stringify(data, null, 2));
	}

	async getCollections(): Promise<string[]> {
		const entries = await readdir(this.folder, {
			withFileTypes: true,
		});
		return entries
			.filter(entry => entry.isFile() && entry.name.endsWith(".json"))
			.map(entry => entry.name.slice(0, -".json".length));
	}

	async ensureCollection(collection: string): Promise<boolean> {
		if (await this.issetCollection(collection)) return false;
		await writeFile(this._path(collection), "[]");
		return true;
	}

	async issetCollection(collection: string): Promise<boolean> {
		try {
			await readFile(this._path(collection));
			return true;
		} catch (err) {
			if (isMissingFile(err)) return false;
			throw new AdapterError(err, {
				collection,
				path: this._path(collection),
			});
		}
	}

	async removeCollection(collection: string): Promise<boolean> {
		await rm(this._path(collection), {
			force: true,
		});
		return true;
	}
}
