import type { Data, DataInternal } from "@wxn0brp/db-core/types/data";
import type { FileCpu } from "@wxn0brp/db-core/types/fileCpu";
import type { VQueryT } from "@wxn0brp/db-core/types/query";
import { matchObj, updateObj } from "@wxn0brp/db-core/utils/process";
import { updateFindObject } from "@wxn0brp/db-core/utils/projection";
import { readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "../format";

export class ___pascal___FileCpu implements FileCpu {
	async read(path: string): Promise<Data[]> {
		try {
			return parse(await readFile(path, "utf-8"));
		} catch (err) {
			if ((err as { code?: string })?.code === "ENOENT") return [];
			throw err;
		}
	}

	async write(path: string, data: Data[]): Promise<void> {
		await writeFile(path, stringify(data));
	}

	async add(file: string, config: VQueryT.Add): Promise<void> {
		const entries = await this.read(file);
		entries.push(config.data as Data);
		await this.write(file, entries);
	}

	async find(file: string, config: VQueryT.Find): Promise<DataInternal[]> {
		const entries = await this.read(file);
		const result: DataInternal[] = [];
		for (const entry of entries) {
			if (matchObj(config, entry))
				result.push(
					updateFindObject(entry, config.findOpts ?? {}) as DataInternal,
				);
		}
		return result;
	}

	async findOne(
		file: string,
		config: VQueryT.FindOne,
	): Promise<DataInternal | false> {
		const entries = await this.read(file);
		for (const entry of entries) {
			if (matchObj(config, entry))
				return updateFindObject(entry, config.findOpts ?? {}) as DataInternal;
		}
		return false;
	}

	async remove(
		file: string,
		config: VQueryT.Remove,
		one: boolean,
	): Promise<DataInternal[]> {
		const entries = await this.read(file);
		const removed: DataInternal[] = [];
		const kept = entries.filter(entry => {
			if (removed.length && one) return true;
			if (matchObj(config, entry)) {
				removed.push(entry);
				return false;
			}
			return true;
		});
		if (removed.length) await this.write(file, kept);
		return removed;
	}

	async update(
		file: string,
		config: VQueryT.Update,
		one: boolean,
	): Promise<DataInternal[]> {
		const entries = await this.read(file);
		const updated: DataInternal[] = [];
		const next = entries.map(entry => {
			if (updated.length && one) return entry;
			if (matchObj(config, entry)) {
				const result = updateObj(config, entry);
				updated.push(result);
				return result;
			}
			return entry;
		});
		if (updated.length) await this.write(file, next);
		return updated;
	}
}
