import { CacheData } from "./types";
import { state } from "./var";

const CACHE_NAME = "benchmark-cache-v1";
const CACHE_KEY = "benchmark-cache.json";
const CACHE_TTL = 10 * 60 * 1000;

const supportsCache = () => typeof caches !== "undefined";

export async function loadFromCache(): Promise<CacheData | null> {
	if (!supportsCache()) return null;
	try {
		const cache = await caches.open(CACHE_NAME);
		const response = await cache.match(CACHE_KEY);
		if (!response) return null;
		const data: CacheData = await response.json();
		if (Date.now() - data.timestamp > CACHE_TTL) {
			await cache.delete(CACHE_KEY);
			return null;
		}
		return data;
	} catch {
		return null;
	}
}

export async function saveToCache() {
	if (!supportsCache()) return;
	const payload: CacheData = {
		timestamp: Date.now(),
		...state,
	};
	try {
		const cache = await caches.open(CACHE_NAME);
		await cache.put(
			CACHE_KEY,
			new Response(JSON.stringify(payload), {
				headers: {
					"content-type": "application/json",
				},
			}),
		);
	} catch {}
}

export async function clearCache() {
	if (supportsCache()) {
		try {
			await caches.delete(CACHE_NAME);
		} catch {}
	}
	location.reload();
}
