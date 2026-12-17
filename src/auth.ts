export interface ResolvedToken {
	token: string;
	wolf: boolean;
}

export function toWolfToken(token: string) {
	return token.startsWith("_wolf_") ? token : `_wolf_${token}`;
}

export function resolveRequestToken(req: {
	body?: {
		auth?: unknown;
	};
	headers?: Record<string, any>;
}): ResolvedToken | null {
	const bodyAuth = req.body?.auth;
	let raw =
		typeof bodyAuth === "string" && bodyAuth.length
			? bodyAuth
			: req.headers?.authorization;
	if (Array.isArray(raw)) raw = raw[0];
	if (typeof raw !== "string" || !raw) return null;

	let token = raw.replace(/^\s*bearer\s+/i, "");
	const wolf = token.startsWith("_wolf_");
	if (wolf) token = token.slice("_wolf_".length);
	return {
		token,
		wolf,
	};
}
