import { chmod, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
	ALL_FIELDS,
	ENV_KEY_PATTERN,
	ENV_SECTIONS,
	FIELD_BY_KEY,
	SEED_KEY_PATTERN,
	type EnvField,
	type EnvSection,
} from "./schema";

export interface SeedEntry {
	key: string;
	value: string;
}

export interface ExtraEntry {
	key: string;
	value: string;
}

export interface ConfigPayload {
	path: string;
	exists: boolean;
	sections: EnvSection[];
	values: Record<string, string>;
	seeds: SeedEntry[];
	extras: ExtraEntry[];
}

export interface ValidationError {
	scope: "field" | "seed" | "extra" | "general";
	key?: string;
	index?: number;
	message: string;
}

function parseValue(raw: string) {
	const trimmed = raw.trim();

	if (trimmed.startsWith('"')) {
		let result = "";
		for (let i = 1; i < trimmed.length; i++) {
			const char = trimmed[i];
			if (char === "\\") {
				const next = trimmed[++i];
				if (next === "n") result += "\n";
				else if (next === "r") result += "\r";
				else if (next === "t") result += "\t";
				else if (next === undefined) result += "\\";
				else result += next;
				continue;
			}
			if (char === '"') return result;
			result += char;
		}
		return result;
	}

	if (trimmed.startsWith("'")) {
		const end = trimmed.indexOf("'", 1);
		return end === -1 ? trimmed.slice(1) : trimmed.slice(1, end);
	}

	const commentIndex = trimmed.search(/\s+#/);
	return (commentIndex === -1 ? trimmed : trimmed.slice(0, commentIndex)).trim();
}

export function parseEnv(content: string) {
	const result = new Map<string, string>();
	const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
			line,
		);
		if (!match) continue;
		result.set(match[1], parseValue(match[2]));
	}

	return result;
}

function formatValue(value: string) {
	if (value === "") return "";
	if (/[\s#"'\\]/.test(value)) {
		return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`;
	}
	return value;
}

function commentLine(text: string) {
	return text
		.split(/\r?\n/)
		.map(line => `# ${line}`.trimEnd())
		.join("\n");
}

function serializeSectionComment(field: EnvField) {
	const defaultValue = field.default;
	if (defaultValue === undefined || defaultValue === "") {
		return commentLine(field.description);
	}
	return commentLine(`${field.description} (default: ${defaultValue})`);
}

function defaultForField(field: EnvField) {
	return field.default ?? "";
}

export async function readPayload(envPath: string): Promise<ConfigPayload> {
	let content = "";
	let exists = false;

	try {
		content = await readFile(envPath, "utf8");
		exists = true;
	} catch (error: any) {
		if (error?.code !== "ENOENT") throw error;
	}

	const map = parseEnv(content);
	const values: Record<string, string> = {};
	for (const field of ALL_FIELDS) {
		values[field.key] = map.get(field.key) ?? defaultForField(field);
	}

	const seeds: SeedEntry[] = [];
	const extras: ExtraEntry[] = [];
	for (const [key, value] of map) {
		if (FIELD_BY_KEY.has(key)) continue;
		if (SEED_KEY_PATTERN.test(key)) {
			seeds.push({
				key,
				value,
			});
			continue;
		}
		extras.push({
			key,
			value,
		});
	}

	return {
		path: envPath,
		exists,
		sections: ENV_SECTIONS,
		values,
		seeds,
		extras,
	};
}

function validateSeedUrl(token: string) {
	try {
		const url = new URL(token);
		if (url.protocol !== "http:" && url.protocol !== "https:")
			return "Seed URL must start with http:// or https://.";
		if (!url.username)
			return "Seed URL must include a server id, e.g. http://server1@localhost:18881.";
		if (!url.hostname) return "Seed URL must include a host.";
		return null;
	} catch {
		return `Invalid seed URL: ${token}`;
	}
}

function stringifyInput(value: unknown) {
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean")
		return String(value);
	return "";
}

export function validatePayload(body: any) {
	const errors: ValidationError[] = [];
	const valuesInput =
		body && typeof body === "object" && !Array.isArray(body) && body.values
			? body.values
			: {};

	const values: Record<string, string> = {};
	for (const field of ALL_FIELDS) {
		let value = stringifyInput(valuesInput[field.key]);
		if (!value && valuesInput[field.key] === undefined)
			value = defaultForField(field);

		if (field.type === "bool" && value !== "true" && value !== "false") {
			if (value === "") value = field.default ?? "false";
			else errors.push({
				scope: "field",
				key: field.key,
				message: "Use true or false.",
			});
		}

		if (
			field.type === "select" &&
			field.options &&
			!field.options.some(option => option.value === value)
		) {
			errors.push({
				scope: "field",
				key: field.key,
				message: `Choose one of: ${field.options.map(o => o.value || "(default)").join(", ")}.`,
			});
		}

		if (field.type === "number" && value.trim() !== "") {
			const parsed = Number(value);
			if (!Number.isFinite(parsed)) {
				errors.push({
					scope: "field",
					key: field.key,
					message: "Enter a number.",
				});
			} else {
				if (field.integer && !Number.isInteger(parsed))
					errors.push({
						scope: "field",
						key: field.key,
						message: "Enter a whole number.",
					});
				if (field.min !== undefined && parsed < field.min)
					errors.push({
						scope: "field",
						key: field.key,
						message: `Minimum is ${field.min}.`,
					});
				if (field.max !== undefined && parsed > field.max)
					errors.push({
						scope: "field",
						key: field.key,
						message: `Maximum is ${field.max}.`,
					});
			}
		}

		if (field.type === "quorum" && value.trim() !== "") {
			if (value !== "majority") {
				const parsed = Number(value);
				if (!Number.isInteger(parsed) || parsed < 1)
					errors.push({
						scope: "field",
						key: field.key,
						message: "Enter a positive whole number or majority.",
					});
			}
		}

		if (field.required && value.trim() === "")
			errors.push({
				scope: "field",
				key: field.key,
				message: "This value is required.",
			});

		values[field.key] = value;
	}

	const seedsInput = Array.isArray(body?.seeds) ? body.seeds : [];
	const seeds: SeedEntry[] = [];
	const seenSeedKeys = new Set<string>();
	for (let index = 0; index < seedsInput.length; index++) {
		const item = seedsInput[index];
		if (!item || typeof item !== "object") {
			errors.push({
				scope: "seed",
				index,
				message: "Invalid seed entry.",
			});
			continue;
		}
		const key = stringifyInput(item.key).trim();
		const value = stringifyInput(item.value).trim();
		if (!key && !value) continue;
		if (!SEED_KEY_PATTERN.test(key)) {
			errors.push({
				scope: "seed",
				index,
				message: "Use SQUIRREL_SEEDS or SQUIRREL_SEED_<name>.",
			});
			continue;
		}
		if (seenSeedKeys.has(key)) {
			errors.push({
				scope: "seed",
				index,
				message: "Duplicate seed variable key.",
			});
			continue;
		}
		seenSeedKeys.add(key);

		const tokens = value.split(/\s+/).filter(Boolean);
		for (const token of tokens) {
			const message = validateSeedUrl(token);
			if (message)
				errors.push({
					scope: "seed",
					index,
					message,
				});
		}
		if (tokens.length) {
			const normalized = tokens.join(" ");
			seeds.push({
				key,
				value: normalized,
			});
		}
	}

	if (!seeds.some(seed => seed.value))
		errors.push({
			scope: "general",
			message: "At least one seed URL is required.",
		});

	const extrasInput = Array.isArray(body?.extras) ? body.extras : [];
	const extras: ExtraEntry[] = [];
	const seenExtraKeys = new Set<string>();
	for (let index = 0; index < extrasInput.length; index++) {
		const item = extrasInput[index];
		if (!item || typeof item !== "object") {
			errors.push({
				scope: "extra",
				index,
				message: "Invalid custom variable.",
			});
			continue;
		}
		const key = stringifyInput(item.key).trim();
		const value = stringifyInput(item.value);
		if (!key && value === "") continue;
		if (!ENV_KEY_PATTERN.test(key)) {
			errors.push({
				scope: "extra",
				index,
				message:
					"Key must start with a letter or underscore and contain only letters, digits and underscores.",
			});
			continue;
		}
		if (FIELD_BY_KEY.has(key) || SEED_KEY_PATTERN.test(key)) {
			errors.push({
				scope: "extra",
				index,
				message: "This key is managed by a section above.",
			});
			continue;
		}
		if (seenExtraKeys.has(key)) {
			errors.push({
				scope: "extra",
				index,
				message: "Duplicate custom variable key.",
			});
			continue;
		}
		seenExtraKeys.add(key);
		extras.push({
			key,
			value,
		});
	}

	if (errors.length) return { errors, content: "" };

	const lines: string[] = [
		"# Generated by env configurator. Run `bun run env` to edit.",
	];

	for (const section of ENV_SECTIONS) {
		if (section.kind === "extras") {
			if (!extras.length) continue;
			lines.push("", `## ----- ${section.title} -----`);
			for (const extra of extras)
				lines.push(`${extra.key}=${formatValue(extra.value)}`);
			continue;
		}

		lines.push("", `## ----- ${section.title} -----`);

		if (section.kind === "seeds") {
			lines.push(commentLine(section.description ?? ""));
			lines.push("");
			for (const seed of seeds)
				lines.push(`${seed.key}=${formatValue(seed.value)}`);
			continue;
		}

		for (const field of section.fields ?? []) {
			lines.push(
				"",
				serializeSectionComment(field),
				`${field.key}=${formatValue(values[field.key] ?? "")}`,
			);
		}
	}

	return {
		errors,
		content: `${lines.join("\n")}\n`,
	};
}

export async function writeEnvFile(envPath: string, content: string) {
	let mode: number | undefined;
	try {
		mode = (await stat(envPath)).mode & 0o777;
	} catch {}

	const tmpPath = path.join(
		path.dirname(envPath),
		`.env.tmp-${process.pid}-${Date.now()}`,
	);

	try {
		await writeFile(tmpPath, content, {
			encoding: "utf8",
			mode: mode ?? 0o600,
		});
		if (mode !== undefined) await chmod(tmpPath, mode);
		await rename(tmpPath, envPath);
	} catch (error) {
		await unlink(tmpPath).catch(() => {});
		throw error;
	}
}
