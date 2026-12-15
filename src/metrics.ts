type Labels = Record<string, string | number>;

const BUCKETS = [
	0.01,
	0.05,
	0.1,
	0.25,
	0.5,
	1,
	2.5,
	5,
	10,
];

function escapeLabel(value: string) {
	return value
		.replace(/\\/g, "\\\\")
		.replace(/\n/g, "\\n")
		.replace(/"/g, '\\"');
}

function series(name: string, labels: Labels) {
	const keys = Object.keys(labels).sort();
	if (!keys.length) return name;
	return `${name}{${keys.map(key => `${key}="${escapeLabel(String(labels[key]))}"`).join(",")}}`;
}

interface Histogram {
	buckets: number[];
	sum: number;
	count: number;
}

export class Metrics {
	private _counters = new Map<string, number>();
	private _gauges = new Map<string, number>();
	private _histograms = new Map<string, Histogram>();

	inc(name: string, labels: Labels = {}, value = 1) {
		const key = series(name, labels);
		this._counters.set(key, (this._counters.get(key) ?? 0) + value);
	}

	set(name: string, labels: Labels, value: number) {
		this._gauges.set(series(name, labels), value);
	}

	observe(name: string, labels: Labels, value: number) {
		const key = series(name, labels);
		let histogram = this._histograms.get(key);
		if (!histogram) {
			histogram = {
				buckets: BUCKETS.map(() => 0),
				sum: 0,
				count: 0,
			};
			this._histograms.set(key, histogram);
		}
		histogram.sum += value;
		histogram.count++;
		BUCKETS.forEach((bucket, index) => {
			if (value <= bucket) histogram.buckets[index]++;
		});
	}

	render() {
		const lines: string[] = [];

		if (this._counters.size) {
			lines.push("# TYPE squirrel_requests_total counter");
			for (const [key, value] of this._counters) lines.push(`${key} ${value}`);
		}

		if (this._gauges.size) {
			lines.push("# TYPE squirrel_server_up gauge");
			for (const [key, value] of this._gauges) lines.push(`${key} ${value}`);
		}

		if (this._histograms.size) {
			lines.push("# TYPE squirrel_request_duration_seconds histogram");
			for (const [key, histogram] of this._histograms) {
				BUCKETS.forEach((bucket, index) => {
					lines.push(
						`${key}_bucket{le="${bucket}"} ${histogram.buckets[index]}`,
					);
				});
				lines.push(`${key}_bucket{le="+Inf"} ${histogram.count}`);
				lines.push(`${key}_sum ${histogram.sum}`);
				lines.push(`${key}_count ${histogram.count}`);
			}
		}

		return `${lines.join("\n")}\n`;
	}
}

export const metrics = new Metrics();
