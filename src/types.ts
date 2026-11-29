export type VariantId = "a" | "b" | "c" | "d";

export type PackageKind = "storage" | "spec";

export type Keyword = "vdb-adapter" | "vdb-spec";

export interface VariantSpec {
	id: VariantId;
	kind: PackageKind;
	keyword: Keyword;
	label: string;
	description: string;
}

export interface ScaffoldOptions {
	variant: VariantId;
	name: string;
	scope: string;
	dir: string;
	coreRange: string;
	description: string;
	author: string;
	repo: string;
	homepage: string;
	github: boolean;
	e2e: boolean;
	licenseYear: string;
}

export interface PackageMeta {
	name: string;
	kind: PackageKind;
	keyword: Keyword;
	version: string;
	repo: string;
	homepage: string;
	description: string;
	dir: string;
	pascal: string;
	camel: string;
	factory: string;
	valtheraFactory: string;
}

export interface FilePlan {
	path: string;
	content: string;
}
