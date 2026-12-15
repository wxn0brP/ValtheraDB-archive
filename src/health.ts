import { logger } from "./logger";
import { DEFAULTS, TIMEOUTS } from "./vars";

interface HealthState {
	up: boolean;
	checkedAt: number;
	failCount: number;
	openUntil: number;
}

export interface HealthSnapshot {
	host: string;
	up: boolean;
	circuitOpen: boolean;
	failCount: number;
}

export class HealthTracker {
	private _states = new Map<string, HealthState>();

	constructor(
		private _ttl = DEFAULTS.healthTtl,
		private _threshold = DEFAULTS.healthFailureThreshold,
		private _openMs = DEFAULTS.healthOpenMs,
		private _maxOpenMs = DEFAULTS.healthMaxOpenMs,
	) {}

	async isUp(host: string, check?: () => Promise<boolean>) {
		const now = Date.now();
		const state = this._states.get(host);

		if (!state) return this._check(host, check, now);
		if (state.openUntil > now) return false;
		if (now - state.checkedAt < this._ttl) return state.up;

		return this._check(host, check, now);
	}

	isDown(host: string) {
		const state = this._states.get(host);
		if (!state || state.checkedAt === 0) return false;
		return !state.up || state.openUntil > Date.now();
	}

	invalidate(host: string) {
		const state = this._states.get(host);
		if (!state) return;
		this._states.set(host, {
			up: state.up,
			checkedAt: 0,
			failCount: 0,
			openUntil: 0,
		});
	}

	snapshot(): HealthSnapshot[] {
		const now = Date.now();
		return [
			...this._states.entries(),
		].map(([host, state]) => ({
			host,
			up: state.up,
			circuitOpen: state.openUntil > now,
			failCount: state.failCount,
		}));
	}

	private async _check(
		host: string,
		check: (() => Promise<boolean>) | undefined,
		now: number,
	) {
		let up = false;
		try {
			up = await (check ?? (() => this._probe(host)))();
		} catch {
			up = false;
		}

		const previous = this._states.get(host);
		const failCount = up ? 0 : (previous?.failCount ?? 0) + 1;
		let openUntil = 0;
		if (!up && failCount >= this._threshold) {
			const backoff = this._openMs * 2 ** (failCount - this._threshold);
			openUntil = now + Math.min(backoff, this._maxOpenMs);
			logger.warn(
				"HEALTH",
				"[V-SQR-19-01] Circuit opened for:",
				host,
				"until:",
				new Date(openUntil).toISOString(),
			);
		}

		this._states.set(host, {
			up,
			checkedAt: now,
			failCount,
			openUntil,
		});
		return up;
	}

	private async _probe(host: string) {
		const res = await fetch(host, {
			method: "GET",
			signal: AbortSignal.timeout(TIMEOUTS.SERVER_CHECK),
		});
		return !!res.status;
	}
}
