import { ValtheraClass } from "@wxn0brp/db-core";
import { DbStorage___pascal___ } from "./action";
import type { ___pascal___Opts } from "./types";

export * from "./action";
export * from "./file";
export * from "./format";
export * from "./types";

export function create___pascal___Adapter(opts: ___pascal___Opts = {}) {
	return new DbStorage___pascal___(opts);
}

export function create___pascal___Valthera(opts: ___pascal___Opts = {}) {
	return new ValtheraClass({
		adapter: new DbStorage___pascal___(opts),
	});
}

export const DYNAMIC = {
	def: create___pascal___Adapter,
};
