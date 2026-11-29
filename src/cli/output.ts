import type { WriteResult } from "../generate";
import type { FilePlan, PackageMeta } from "../types";

const DOCS_URL = "https://wxn0brp.github.io/ValtheraDB/dev/adapter";

export function printPlan(meta: PackageMeta, plan: FilePlan[]) {
	console.log(`Package: ${meta.name} (${meta.keyword})`);
	console.log(`Target:  ${meta.dir}`);
	console.log(`Files (${plan.length}):`);
	for (const file of plan) console.log(`  ${file.path}`);
}

export function printReport(
	meta: PackageMeta,
	result: WriteResult,
	install: boolean,
) {
	console.log(`Created ${result.files.length} files in ${result.dir}`);
	console.log("");
	console.log("Next steps:");
	if (!install) console.log(`  cd ${meta.dir} && bun install`);
	console.log("  bun run build");
	console.log("  bun test");
	console.log("  valthera-e2e");
	console.log("");
	console.log(`Docs: ${DOCS_URL}`);
}

export function reportJson(
	meta: PackageMeta,
	plan: FilePlan[],
	result?: WriteResult,
) {
	return JSON.stringify(
		{
			meta,
			files: plan.map(file => file.path),
			...(result
				? {
						dir: result.dir,
					}
				: {}),
		},
		null,
		2,
	);
}
