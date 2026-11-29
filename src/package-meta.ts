import { adapterVersion, camelCase, pascalCase } from "./naming";
import type { TemplateVars } from "./template-engine";
import type { PackageMeta, ScaffoldOptions } from "./types";
import { variant } from "./variants";

export function repoBaseName(opts: ScaffoldOptions) {
	return `ValtheraDB-${variant(opts.variant).kind}-${opts.name}`;
}

export function packageMeta(opts: ScaffoldOptions): PackageMeta {
	const spec = variant(opts.variant);
	const pascal = pascalCase(opts.name);
	const camel = camelCase(opts.name);
	const scope = opts.scope ? `${opts.scope.replace(/\/+$/, "")}/` : "";

	return {
		name: `${scope}db-${spec.kind}-${opts.name}`,
		kind: spec.kind,
		keyword: spec.keyword,
		version: adapterVersion(opts.coreRange),
		repo: opts.repo,
		homepage: opts.homepage,
		description: opts.description,
		dir: opts.dir,
		pascal,
		camel,
		factory: `create${pascal}Adapter`,
		valtheraFactory: `create${pascal}Valthera`,
	};
}

export function templateVars(opts: ScaffoldOptions): TemplateVars {
	const meta = packageMeta(opts);

	return {
		name: opts.name,
		package: meta.name,
		pascal: meta.pascal,
		camel: meta.camel,
		scope: opts.scope,
		version: meta.version,
		core: opts.coreRange,
		keyword: meta.keyword,
		kind: meta.kind,
		repo: meta.repo,
		homepage: meta.homepage,
		author: opts.author,
		year: opts.licenseYear,
		description: meta.description,
		factory: meta.factory,
		valtheraFactory: meta.valtheraFactory,
	};
}
