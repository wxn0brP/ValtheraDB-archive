import { logger } from "./logger";
import { DEFAULTS } from "./vars";

export interface RetryOptions {
	retries?: number;
	baseDelay?: number;
	maxDelay?: number;
	timeoutMs?: number;
	shouldRetry?: (error: any) => boolean;
}

export async function withRetry<T>(
	op: string,
	fn: () => Promise<T>,
	options: RetryOptions = {},
): Promise<T> {
	const retries = options.retries ?? DEFAULTS.clientRetries;
	const baseDelay = options.baseDelay ?? DEFAULTS.clientRetryBaseDelay;
	const maxDelay = options.maxDelay ?? DEFAULTS.clientRetryMaxDelay;

	const call = () =>
		options.timeoutMs ? withTimeout(options.timeoutMs, fn) : fn();

	for (let attempt = 0; ; attempt++) {
		try {
			return await call();
		} catch (error) {
			if (attempt >= retries) throw error;
			if (options.shouldRetry && !options.shouldRetry(error)) throw error;

			const capped = Math.min(maxDelay, baseDelay * 2 ** attempt);
			const delay = capped * (0.5 + Math.random() * 0.5);
			logger.debug(
				"RETRY",
				"[V-SQR-20-01] retrying",
				op,
				"attempt:",
				attempt + 1,
				"delay:",
				Math.round(delay),
			);
			await new Promise(resolve => setTimeout(resolve, delay));
		}
	}
}

export async function withTimeout<T>(
	ms: number,
	fn: () => Promise<T>,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			fn(),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("Upstream timeout")), ms);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}
