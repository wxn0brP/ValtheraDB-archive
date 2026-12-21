import type { VQueryT } from "@wxn0brp/db-core/types/query";
import { FileAdapter } from "@wxn0brp/db-storage-dir";
import { FileAdapterUtils } from "@wxn0brp/db-storage-dir/adapter.utils";
import { basename } from "path";
import { createIndex } from "./idx/create";
import { getIndexConditions, IndexStore } from "./idx/store";
import type { IndexConfig } from "./types";
import { convertResultToArray } from "./utils";

export interface IndexDirActions extends FileAdapter {
	createIndex(config: VQueryT.CreateIndex | string): Promise<void>;
}

export function createIndexDirAdapter(
	action: FileAdapter,
	indexConfig: IndexConfig,
): IndexDirActions {
	const store = new IndexStore(action.folder);
	const getSortedFilesOriginal = action.utils.getSortedFiles.bind(action.utils);

	const hasIndex = (collection: string) =>
		Boolean(indexConfig[collection]?.length);

	const getActiveKeys = async (collection: string) => {
		const keys = indexConfig[collection];
		if (!keys?.length) return null;

		const active: string[] = [];
		for (const key of keys) {
			const index = await store.get(collection, key);
			if (index.exists) active.push(key);
		}
		return active.length > 0 ? active : null;
	};

	const getSortedFiles: FileAdapterUtils["getSortedFiles"] = async (
		folder,
		query,
		opts,
	) => {
		const files = await getSortedFilesOriginal(folder, query, opts);
		if (
			!hasIndex(query.collection) ||
			!query.search ||
			typeof query.search !== "object"
		)
			return files;

		let candidateFiles: Set<number> | null = null;

		for (const key of indexConfig[query.collection]) {
			const index = await store.get(query.collection, key);
			if (!index.exists) continue;

			for (const condition of getIndexConditions(query.search, key)) {
				const found = store.range(index, condition);
				if (!found) continue;

				candidateFiles = candidateFiles
					? new Set(
							[
								...candidateFiles,
							].filter(file => found.has(file)),
						)
					: new Set(found);
				if (candidateFiles.size === 0) break;
			}
			if (candidateFiles?.size === 0) break;
		}

		if (candidateFiles === null) return files;
		return files.filter(file =>
			candidateFiles.has(parseInt(file.replace(".db", ""), 10)),
		);
	};

	action.utils.getSortedFiles = getSortedFiles.bind(action.utils);

	const updaterTouchesKeys = (updater: any, keys: string[]) => {
		if (!updater || typeof updater !== "object") return true;
		for (const [field, value] of Object.entries(updater)) {
			if (keys.includes(field)) return true;
			if (field.startsWith("$") && value && typeof value === "object") {
				if (Object.keys(value).some(key => keys.includes(key))) return true;
			}
		}
		return false;
	};

	let fileCpuWrapped = false;
	const wrapFileCpu = () => {
		if (fileCpuWrapped) return;
		fileCpuWrapped = true;

		const originalFileCpu = action.fileCpu;
		const getFileNum = (file: string) =>
			parseInt(basename(file).replace(".db", ""), 10);

		action.fileCpu = new Proxy(originalFileCpu, {
			get(target, prop, receiver) {
				const value = Reflect.get(target, prop, receiver);
				if (typeof value !== "function") return value;

				if (prop === "add") {
					return async (file: string, config: VQueryT.Add, opts: any) => {
						const result = await value.call(target, file, config, opts);
						const keys = await getActiveKeys(config.collection);
						if (!keys?.length) return result;

						const fileNum = getFileNum(file);
						for (const key of keys) {
							const index = await store.get(config.collection, key);
							store.addDocs(
								index,
								[
									key,
								],
								[
									config.data,
								],
								fileNum,
							);
						}
						return result;
					};
				}

				if (prop === "remove") {
					return async (
						file: string,
						config: VQueryT.Remove,
						one: boolean,
						opts: any,
					) => {
						const result = await value.call(target, file, config, one, opts);
						const keys = await getActiveKeys(config.collection);
						if (!keys?.length) return result;

						const matches = convertResultToArray(result);
						if (matches.length === 0) return result;

						const fileNum = getFileNum(file);
						for (const key of keys) {
							const index = await store.get(config.collection, key);
							store.removeDocs(
								index,
								[
									key,
								],
								matches,
								fileNum,
							);
						}
						return result;
					};
				}

				if (prop === "update") {
					return async (
						file: string,
						config: VQueryT.Update,
						one: boolean,
						opts: any,
					) => {
						const keys = await getActiveKeys(config.collection);
						if (!keys?.length || !updaterTouchesKeys(config.updater, keys))
							return await value.call(target, file, config, one, opts);

						const oldData = convertResultToArray(
							await target.find(file, config, opts),
						);
						if (oldData.length === 0) return [];

						const result = await value.call(target, file, config, one, opts);
						const newData = convertResultToArray(result);
						const fileNum = getFileNum(file);
						for (const key of keys) {
							const index = await store.get(config.collection, key);
							store.removeDocs(
								index,
								[
									key,
								],
								oldData,
								fileNum,
							);
							store.addDocs(
								index,
								[
									key,
								],
								newData,
								fileNum,
							);
						}
						return result;
					};
				}

				return value.bind(target);
			},
		});
	};

	if (Object.keys(indexConfig).length > 0) wrapFileCpu();

	const originalInit = action.init.bind(action);
	let indexesBuilt = false;
	action.init = async (...args: any[]) => {
		await originalInit(...args);
		if (indexesBuilt) return;
		indexesBuilt = true;

		for (const [collection, keys] of Object.entries(indexConfig)) {
			if (!keys?.length) continue;
			await createIndex(action, collection, keys, store);
		}
	};

	const indexDirAction = action as IndexDirActions;
	const dirCaps = (action as any).capabilities ?? {};
	(indexDirAction as any).capabilities = {
		transactions: dirCaps.transactions ?? true,
		indexes: true,
		persistent: dirCaps.persistent ?? true,
	};

	const originalClose = action.close.bind(action);
	indexDirAction.close = async (...args: any[]) => {
		await store.close();
		await originalClose(...args);
	};

	indexDirAction.createIndex = async (config: VQueryT.CreateIndex | string) => {
		const collection = typeof config === "string" ? config : config.collection;
		const fields =
			typeof config === "string" ? undefined : config.index?.fields;
		const keys = fields?.length ? fields : indexConfig[collection];
		if (!keys?.length) return;

		await store.flush();
		indexConfig[collection] = keys;
		wrapFileCpu();

		for (const key of keys) {
			const index = await store.get(collection, key);
			index.groups.clear();
			index.byFile.clear();
			index.sorted = null;
			index.dirty = true;
		}

		await createIndex(action, collection, keys, store);
	};

	return indexDirAction;
}
