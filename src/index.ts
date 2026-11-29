import { ValtheraClass } from "@wxn0brp/db-core";
import { AdapterLength, Opts } from "./adapter";

export function createLengthValthera(opts: Opts) {
	return new ValtheraClass({
		adapter: new AdapterLength(opts),
	});
}

export const DYNAMIC = {
	def: (opts: Opts) => new AdapterLength(opts),
};
