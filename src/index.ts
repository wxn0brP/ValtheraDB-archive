import { ValtheraClass } from "@wxn0brp/db-core";
import { AdapterCsv, Opts } from "./adapter";

export function createCsvValthera(opts: Opts) {
	const csvStorage = new AdapterCsv(opts);
	return new ValtheraClass({
		adapter: csvStorage,
	});
}

export const DYNAMIC = {
	def: (opts: Opts) => new AdapterCsv(opts),
};
