import { AdapterBase } from "@wxn0brp/db-core/base/adapter";
import { UnsupportedOperationError } from "@wxn0brp/db-core/errors";
import type { DataInternal } from "@wxn0brp/db-core/types/data";
import type { VQueryT } from "@wxn0brp/db-core/types/query";
import type { ___pascal___Opts } from "./types";
import { version } from "./version";

export class DbStorage___pascal___ extends AdapterBase {
	version = version;
	capabilities = {
		transactions: false,
		indexes: false,
		persistent: true,
	};

	constructor(public opts: ___pascal___Opts = {}) {
		super();
	}

	async init() {
		// TODO: open the connection / prepare the backend.
	}

	async close() {
		// TODO: release the connection.
	}

	async getCollections(): Promise<string[]> {
		throw new UnsupportedOperationError("getCollections");
	}

	async ensureCollection(collection: string): Promise<boolean> {
		throw new UnsupportedOperationError("ensureCollection", {
			collection,
		});
	}

	async issetCollection(collection: string): Promise<boolean> {
		throw new UnsupportedOperationError("issetCollection", {
			collection,
		});
	}

	async removeCollection(collection: string): Promise<boolean> {
		throw new UnsupportedOperationError("removeCollection", {
			collection,
		});
	}

	async add(config: VQueryT.Add): Promise<DataInternal> {
		throw new UnsupportedOperationError("add", {
			collection: config.collection,
		});
	}

	async find(config: VQueryT.Find): Promise<DataInternal[]> {
		throw new UnsupportedOperationError("find", {
			collection: config.collection,
		});
	}

	async findOne(config: VQueryT.FindOne): Promise<DataInternal | null> {
		throw new UnsupportedOperationError("findOne", {
			collection: config.collection,
		});
	}

	async update(config: VQueryT.Update): Promise<DataInternal[]> {
		throw new UnsupportedOperationError("update", {
			collection: config.collection,
		});
	}

	async updateOne(config: VQueryT.Update): Promise<DataInternal | null> {
		throw new UnsupportedOperationError("updateOne", {
			collection: config.collection,
		});
	}

	async remove(config: VQueryT.Remove): Promise<DataInternal[]> {
		throw new UnsupportedOperationError("remove", {
			collection: config.collection,
		});
	}

	async removeOne(config: VQueryT.Remove): Promise<DataInternal | null> {
		throw new UnsupportedOperationError("removeOne", {
			collection: config.collection,
		});
	}
}
