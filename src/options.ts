import { assertValidName, detectCoreRange, nitUser } from "./naming";
import type { ScaffoldOptions, VariantId } from "./types";
import { isVariantId, variant } from "./variants";
import type { CliArgs } from "./cli/args";

export interface Answers {
	variant?: VariantId;
	name?: string;
	scope?: string;
	dir?: string;
	core?: string;
	author?: string;
	desc?: string;
	repo?: string;
	homepage?: string;
	github?: boolean;
	e2e?: boolean;
}

export function resolveOptions(
	args: CliArgs,
	answers: Answers = {},
): ScaffoldOptions {
	const variantId = answers.variant ?? args.variant;
	if (!variantId)
		throw new Error("Missing adapter variant. Use --variant a|b|c|d.");
	if (!isVariantId(variantId))
		throw new Error(`Unknown variant "${variantId}". Use a, b, c or d.`);

	const name = (answers.name ?? args.name ?? "").trim();
	assertValidName(name);

	const spec = variant(variantId);
	const author = answers.author ?? args.author ?? nitUser();
	const scope = answers.scope ?? args.scope ?? `@${nitUser().toLowerCase()}`;
	const coreRange = answers.core ?? args.core ?? detectCoreRange();
	const repoBase = `ValtheraDB-${spec.kind}-${name}`;
	const repo = answers.repo ?? `https://github.com/${author}/${repoBase}.git`;
	const homepage = answers.homepage ?? repo.replace(/\.git$/, "");
	const description =
		answers.desc ??
		`ValtheraDB ${spec.kind === "spec" ? "specialized" : "storage"} adapter for ${name}`;

	return {
		variant: variantId,
		name,
		scope,
		dir: answers.dir ?? args.dir ?? `./db-${spec.kind}-${name}`,
		coreRange,
		description,
		author,
		repo,
		homepage,
		github: answers.github ?? args.github,
		e2e: answers.e2e ?? args.e2e,
		licenseYear: String(new Date().getFullYear()),
	};
}
