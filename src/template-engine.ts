import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { FilePlan } from "./types";

export interface TemplateVars {
	[token: string]: string;
}

export interface RenderOptions {
	exclude?: string[];
}

const TOKEN_RE = /___([A-Za-z][A-Za-z0-9]*)___/g;

export function templatesDir() {
	return fileURLToPath(new URL("../templates/", import.meta.url));
}

function walk(dir: string, base = dir): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) {
			found.push(...walk(full, base));
		} else {
			found.push(relative(base, full).split(sep).join("/"));
		}
	}
	return found;
}

export function substitute(content: string, vars: TemplateVars) {
	return content.replace(TOKEN_RE, (raw, token: string) => {
		if (!Object.hasOwn(vars, token))
			throw new Error(`Unknown template token ${raw}`);
		return vars[token];
	});
}

export function renderTemplates(
	dirs: string[],
	vars: TemplateVars,
	opts: RenderOptions = {},
): FilePlan[] {
	const files = new Map<string, string>();
	for (const dir of dirs)
		for (const source of walk(dir)) {
			const path = source.endsWith(".tmpl")
				? source.slice(0, -".tmpl".length)
				: source;
			files.set(
				path,
				substitute(readFileSync(join(dir, source), "utf-8"), vars),
			);
		}

	const exclude = opts.exclude ?? [];
	const plan: FilePlan[] = [];
	for (const [path, content] of files) {
		if (exclude.some(prefix => path.startsWith(prefix))) continue;
		plan.push({
			path,
			content,
		});
	}

	return plan.sort((a, b) => a.path.localeCompare(b.path));
}
