import { AdapterBase } from "@wxn0brp/db-core/base/adapter";
import { pathRepair } from "@wxn0brp/db-core/base/customFileCpu";
import { AdapterError, AdapterInitError } from "@wxn0brp/db-core/errors";
import { addId } from "@wxn0brp/db-core/helpers/addId";
import type { DataInternal } from "@wxn0brp/db-core/types/data";
import type { VQueryT } from "@wxn0brp/db-core/types/query";
import { findUtil } from "@wxn0brp/db-core/utils/findUtil";
import { access, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ___pascal___FileCpu } from "./file";
import type { ___pascal___Opts } from "./types";
import { version } from "./version";

export class DbStorage___pascal___ extends AdapterBase {
	version = version;
	fileCpu: ___pascal___FileCpu;

	constructor(public opts: ___pascal___Opts = {}) {
		super();
		this.fileCpu = new ___pascal___FileCpu();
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
		return join(this.folder, `${pathRepair(collection)}.log`);
	}

	async getCollections(): Promise<string[]> {
		const entries = await readdir(this.folder, {
			withFileTypes: true,
		});
		return entries
			.filter(entry => entry.isFile() && entry.name.endsWith(".log"))
			.map(entry => entry.name.slice(0, -".log".length));
	}

	async ensureCollection(collection: string): Promise<boolean> {
		if (await this.issetCollection(collection)) return false;
		await writeFile(this._path(collection), "");
		return true;
	}

	async issetCollection(collection: string): Promise<boolean> {
		try {
			await access(this._path(collection));
			return true;
		} catch (err) {
			if ((err as { code?: string })?.code === "ENOENT") return false;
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

	async add(config: VQueryT.Add): Promise<DataInternal> {
		await this.ensureCollection(config.collection);
		await addId(config, this);
		await this.fileCpu.add(this._path(config.collection), config);
		return config.data as DataInternal;
	}

	async find(config: VQueryT.Find): Promise<DataInternal[]> {
		await this.ensureCollection(config.collection);
		const data = await findUtil(config, this.fileCpu, [
			this._path(config.collection),
		]);
		return data ?? [];
	}

	async findOne(config: VQueryT.FindOne): Promise<DataInternal | null> {
		await this.ensureCollection(config.collection);
		const data = await this.fileCpu.findOne(
			this._path(config.collection),
			config,
		);
		return data || null;
	}

	async update(config: VQueryT.Update): Promise<DataInternal[]> {
		await this.ensureCollection(config.collection);
		return await this.fileCpu.update(
			this._path(config.collection),
			config,
			false,
		);
	}

	async updateOne(config: VQueryT.Update): Promise<DataInternal | null> {
		await this.ensureCollection(config.collection);
		const res = await this.fileCpu.update(
			this._path(config.collection),
			config,
			true,
		);
		return res.length ? res[0] : null;
	}

	async remove(config: VQueryT.Remove): Promise<DataInternal[]> {
		await this.ensureCollection(config.collection);
		return await this.fileCpu.remove(
			this._path(config.collection),
			config,
			false,
		);
	}

	async removeOne(config: VQueryT.Remove): Promise<DataInternal | null> {
		await this.ensureCollection(config.collection);
		const res = await this.fileCpu.remove(
			this._path(config.collection),
			config,
			true,
		);
		return res.length ? res[0] : null;
	}
}
