import { forgeTypedValthera, ValtheraClass } from "@wxn0brp/db-core";
import { DbSpec___pascal___ } from "./action";
import type { ___pascal___Opts } from "./types";

export * from "./action";
export * from "./types";

export function create___pascal___Adapter(opts: ___pascal___Opts = {}) {
	return new DbSpec___pascal___(opts);
}

export function create___pascal___Valthera(opts: ___pascal___Opts = {}) {
	return forgeTypedValthera(
		new ValtheraClass({
			adapter: new DbSpec___pascal___(opts),
		}),
	);
}

export const DYNAMIC = {
	def: create___pascal___Adapter,
};
