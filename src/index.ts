import { ValtheraClass } from "@wxn0brp/db-core";
import { LengthAdapter, Opts } from "./adapter";

export function createLengthValthera(opts: Opts) {
	return new ValtheraClass({
		adapter: new LengthAdapter(opts),
	});
}

export const DYNAMIC = {
	def: (opts: Opts) => new LengthAdapter(opts),
};
