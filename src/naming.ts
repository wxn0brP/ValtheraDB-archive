import { existsSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";

export const DEFAULT_CORE_RANGE = "^0.13.0";

export function nitUser() {
	return process.env.NIT_USER || userInfo().username;
}

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

export function assertValidName(name: string) {
	if (!NAME_RE.test(name))
		throw new Error(
			`Invalid adapter name "${name}": use lowercase letters, digits and dashes`,
		);
}

export function pascalCase(name: string) {
	return name
		.split(/[-_]+/)
		.filter(Boolean)
		.map(part => part[0].toUpperCase() + part.slice(1))
		.join("");
}

export function camelCase(name: string) {
	const pascal = pascalCase(name);
	return pascal[0].toLowerCase() + pascal.slice(1);
}

export function coreMinor(coreRange: string) {
	const match = /\d+\.(\d+)\./.exec(coreRange);
	if (!match) throw new Error(`Cannot parse core minor from "${coreRange}"`);
	return Number(match[1]);
}

export function adapterVersion(coreRange: string) {
	return `0.${coreMinor(coreRange)}0.0`;
}

export function detectCoreRange(cwd = process.cwd()) {
	let dir = resolve(cwd);
	while (true) {
		const pkgPath = join(
			dir,
			"node_modules",
			"@wxn0brp",
			"db-core",
			"package.json",
		);
		if (existsSync(pkgPath)) {
			try {
				const version = JSON.parse(readFileSync(pkgPath, "utf-8"))
					.version as string;
				if (version) return `^${version}`;
			} catch {}
		}
		const parent = dirname(dir);
		if (parent === dir) return DEFAULT_CORE_RANGE;
		dir = parent;
	}
}
