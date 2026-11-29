import { forgeTypedValthera, ValtheraClass } from "@wxn0brp/db-core";
import type { Collection } from "@wxn0brp/db-core/helpers/collection";
import { AdapterGed } from "./adapter";
import type { GedEntry, GedTag } from "./types";

export type GedCollections<Tags extends string = GedTag> = {
	[K in Tags]: Collection<GedEntry>;
};

export function createGedValthera<Tags extends string = GedTag>(
	file: string,
): ValtheraClass & GedCollections<Tags> {
	const adapter = new AdapterGed(file);
	return forgeTypedValthera(
		new ValtheraClass({
			adapter,
		}),
	) as any;
}

export * from "./adapter";
export * from "./types";

export const DYNAMIC = {
	def: (file: string) => new AdapterGed(file),
};
