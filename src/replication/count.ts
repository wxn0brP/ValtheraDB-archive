import type { VQueryT } from "@wxn0brp/db-core/types/query";
import { QuorumResult, withQuorum } from "../quorum";
import { fullScanReq } from "../router/fullScan";
import { Squirrel } from "../squirrel";
import { replicationFind } from "./find";

export async function replicationCount(
	squirrel: Squirrel,
	id: string,
	query: VQueryT.Count,
): Promise<any> {
	if (id) {
		const rows = await replicationFind(squirrel, id, query as any);
		if (rows instanceof QuorumResult)
			return withQuorum(rows.value.length, rows.status);
		return rows.length;
	}
	return fullScanReq(squirrel, query as any, "count");
}
