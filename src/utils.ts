import { ServerInfo } from "./types";

export function hashString(key: string) {
	let h = 2166136261;
	for (let i = 0; i < key.length; i++) {
		h ^= key.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

export function parseServerInfo(url: string): ServerInfo {
	const u = new URL(url);
	const id = u.username;
	const password = u.password;
	const zone = u.searchParams.get("zone") ?? undefined;
	if (zone) u.searchParams.delete("zone");
	u.username = "";
	u.password = "";

	const info: ServerInfo = {
		id,
		host: u.toString(),
	};
	if (zone) info.zone = zone;

	if (password) {
		info.redirectHost = decodeURIComponent(password);
		if (!info.redirectHost.startsWith("http"))
			info.redirectHost = "https://" + info.redirectHost;
	}

	return info;
}

export function collectSeeds() {
	const seeds: string[] = [];

	const splitSeeds = (value: string): string[] =>
		value
			.split(" ")
			.map(s => s.trim())
			.filter(Boolean);

	for (const [key, value] of Object.entries(process.env))
		if (key.startsWith("SQUIRREL_SEED_") && value)
			seeds.push(...splitSeeds(value));

	if (process.env.SQUIRREL_SEEDS)
		seeds.push(...splitSeeds(process.env.SQUIRREL_SEEDS));

	return seeds;
}

export async function mapWithConcurrency<T, R>(
	items: T[],
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let cursor = 0;

	const workers = Array.from(
		{
			length: Math.max(1, Math.min(limit, items.length)),
		},
		async () => {
			while (true) {
				const index = cursor++;
				if (index >= items.length) return;
				results[index] = await fn(items[index], index);
			}
		},
	);

	await Promise.all(workers);
	return results;
}

export function resolveQuorum(
	value: number | "majority" | undefined,
	fallback: number,
	total: number,
) {
	const quorum = value ?? fallback;
	if (quorum === "majority") return Math.floor(total / 2) + 1;
	return Math.max(1, quorum);
}
