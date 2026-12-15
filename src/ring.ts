import { hashString } from "./utils";

export interface RingNode {
	token: number;
	serverId: string;
}

export function buildRing(serverIds: string[], vnodes: number): RingNode[] {
	if (!vnodes) return [];
	const nodes: RingNode[] = [];
	for (const id of serverIds) {
		for (let i = 0; i < vnodes; i++) {
			nodes.push({
				token: hashString(`${id}#${i}`),
				serverId: id,
			});
		}
	}
	return nodes.sort((a, b) => a.token - b.token);
}

export function ringOwner(ring: RingNode[], key: string): string | null {
	if (!ring.length) return null;
	const hash = hashString(key);
	let low = 0;
	let high = ring.length;
	while (low < high) {
		const mid = (low + high) >> 1;
		if (ring[mid].token < hash) low = mid + 1;
		else high = mid;
	}
	return ring[low % ring.length].serverId;
}

export function ringKey(epoch: {
	start: number;
	serverIds: string[];
	vnodes?: number;
}) {
	return `${epoch.start}|${epoch.vnodes ?? 0}|${epoch.serverIds.join(",")}`;
}
