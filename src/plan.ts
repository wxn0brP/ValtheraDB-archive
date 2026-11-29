import { join } from "node:path";
import { assertValidName } from "./naming";
import { templateVars } from "./package-meta";
import { renderTemplates, templatesDir } from "./template-engine";
import type { FilePlan, ScaffoldOptions } from "./types";
import { variant } from "./variants";

const TOKEN_RE = /___[A-Za-z][A-Za-z0-9]*___/;

export function buildPlan(opts: ScaffoldOptions): FilePlan[] {
	assertValidName(opts.name);
	const spec = variant(opts.variant);

	const dirs = [
		join(templatesDir(), "common"),
		join(templatesDir(), spec.id),
	];
	const exclude = [
		...(!opts.github
			? [
					".github/",
				]
			: []),
		...(!opts.e2e
			? [
					"valthera-e2e/",
				]
			: []),
	];

	const plan = renderTemplates(dirs, templateVars(opts), {
		exclude,
	});

	for (const file of plan) {
		if (file.path.startsWith("/") || file.path.split("/").includes(".."))
			throw new Error(`Unsafe file path in plan: ${file.path}`);
		if (TOKEN_RE.test(file.content))
			throw new Error(`Unresolved template token in ${file.path}`);
	}

	return plan;
}
