import { resolveRequestToken } from "@wxn0brp/db-server-utils/auth";
import { RouteHandler } from "@wxn0brp/falcon-frame";
import { timingSafeEqual } from "crypto";
import { wolfToken } from "./vars";

function safeCompare(a: string, b: string) {
	if (a.length !== b.length) return false;
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	return timingSafeEqual(bufA, bufB);
}

export const authMiddleware: RouteHandler = async (req, res, next) => {
	const resolved = resolveRequestToken(req);

	if (!resolved) {
		console.warn(
			`[AUTH] Failed: no token provided from ${req.ip || "unknown"}`,
		);
		return res.status(401).json({
			err: true,
			msg: "Access denied. No token provided.",
		});
	}

	if (!wolfToken || !safeCompare(resolved.token, wolfToken)) {
		console.warn(`[AUTH] Failed: invalid token from ${req.ip || "unknown"}`);
		return res.status(401).json({
			err: true,
			msg: "Invalid token.",
		});
	}

	next();
};
