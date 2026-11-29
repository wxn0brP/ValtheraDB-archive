import { AdapterBase } from "@wxn0brp/db-core/base/adapter";
import { addId } from "@wxn0brp/db-core/helpers/addId";
import type { Data, DataInternal } from "@wxn0brp/db-core/types/data";
import type { VQueryT } from "@wxn0brp/db-core/types/query";
import { findUtil } from "@wxn0brp/db-core/utils/findUtil";
import { matchObj, updateObj } from "@wxn0brp/db-core/utils/process";
import { updateFindObject } from "@wxn0brp/db-core/utils/projection";
import type { ___pascal___Opts } from "./types";
import { version } from "./version";

export class DbSpec___pascal___ extends AdapterBase {
	version = version;
	capabilities = {
		transactions: false,
		indexes: false,
		persistent: false,
	};
	_collections = new Map<string, Data[]>();

	constructor(public opts: ___pascal___Opts = {}) {
		super();
	}

	async getCollections(): Promise<string[]> {
		return [ ...this._collections.keys() ];
	}

	async ensureCollection(collection: string): Promise<boolean> {
		if (this._collections.has(collection)) return false;
		this._collections.set(collection, []);
		return true;
	}

	async issetCollection(collection: string): Promise<boolean> {
		return this._collections.has(collection);
	}

	async removeCollection(collection: string): Promise<boolean> {
		return this._collections.delete(collection);
	}

	async add(config: VQueryT.Add): Promise<DataInternal> {
		await this.ensureCollection(config.collection);
		await addId(config, this);
		this._collections.get(config.collection)!.push(config.data as Data);
		return config.data as DataInternal;
	}

	async find(config: VQueryT.Find): Promise<DataInternal[]> {
		const entries = this._collections.get(config.collection) ?? [];
		const matched: Data[] = [];
		for (const entry of entries) {
			if (matchObj(config, entry))
				matched.push(updateFindObject(entry, config.findOpts ?? {}) as Data);
		}
		return findUtil(config, matched, []) as Promise<DataInternal[]>;
	}

	async findOne(config: VQueryT.FindOne): Promise<DataInternal | null> {
		const entries = this._collections.get(config.collection) ?? [];
		for (const entry of entries) {
			if (matchObj(config, entry))
				return updateFindObject(entry, config.findOpts ?? {}) as DataInternal;
		}
		return null;
	}

	async remove(config: VQueryT.Remove): Promise<DataInternal[]> {
		const entries = this._collections.get(config.collection) ?? [];
		const removed: DataInternal[] = [];
		const kept = entries.filter(entry => {
			if (matchObj(config, entry)) {
				removed.push(entry);
				return false;
			}
			return true;
		});
		this._collections.set(config.collection, kept);
		return removed;
	}

	async removeOne(config: VQueryT.Remove): Promise<DataInternal | null> {
		const entries = this._collections.get(config.collection) ?? [];
		const index = entries.findIndex(entry => matchObj(config, entry));
		if (index === -1) return null;
		const [ removed ] = entries.splice(index, 1);
		return removed as DataInternal;
	}

	async update(config: VQueryT.Update): Promise<DataInternal[]> {
		const entries = this._collections.get(config.collection) ?? [];
		const updated: DataInternal[] = [];
		for (const entry of entries) {
			if (matchObj(config, entry)) updated.push(updateObj(config, entry));
		}
		return updated;
	}

	async updateOne(config: VQueryT.Update): Promise<DataInternal | null> {
		const entries = this._collections.get(config.collection) ?? [];
		for (const entry of entries) {
			if (matchObj(config, entry)) return updateObj(config, entry);
		}
		return null;
	}
}
