import type { VQueryT } from "@wxn0brp/db-core/types/query";

export function buildWhere(
	config: VQueryT.Find | VQueryT.Update | VQueryT.Remove,
): unknown {
	// TODO: map config.search operators ($gt, $in, $regex, ...) to the backend.
	return config.search;
}
