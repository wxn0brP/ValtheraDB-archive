import { parseArgs } from "node:util";
import { nitUser } from "../naming";
import type { VariantId } from "../types";
import { VARIANT_LIST, isVariantId } from "../variants";

export interface CliArgs {
	variant?: VariantId;
	name?: string;
	scope?: string;
	dir?: string;
	core?: string;
	author?: string;
	github: boolean;
	e2e: boolean;
	install: boolean;
	force: boolean;
	dryRun: boolean;
	json: boolean;
	help: boolean;
}

export function printHelp() {
	const variants = VARIANT_LIST.map(spec => `  ${spec.label}`).join("\n");
	const user = nitUser();

	console.log(
		`
Usage: create-db-adapter [options]

ValtheraDB adapter scaffold generator. Run it without options for the
interactive wizard, or pass --variant and --name to generate without prompts.

Options:
  -v, --variant <a|b|c|d>   Adapter variant
  -n, --name <name>         Adapter name, e.g. postgres
  -d, --dir <path>          Target directory (default: ./db-storage-<name>)
  -s, --scope <@scope>      npm scope (default: @${user.toLowerCase()})
      --author <author>     Package author (default: ${user})
      --core <range>        Core version range (default: detected or ^0.13.0)
      --no-github           Skip the GitHub Actions workflow
      --no-e2e              Skip the valthera-e2e suite
      --no-install          Skip bun install after generating
  -f, --force               Allow writing into a non-empty directory
      --dry-run             Print the file plan without writing
      --json                Machine-readable output (no wizard, no install)
  -h, --help                Show this help

Variants:
${variants}

Examples:
  create-db-adapter
  create-db-adapter -v a -n csv
  create-db-adapter -v c -n postgres -d ./db-storage-postgres
`.trim(),
	);
}

export function getArgs(argv = process.argv.slice(2)): CliArgs {
	const { values } = parseArgs({
		args: argv,
		options: {
			variant: {
				type: "string",
				short: "v",
			},
			name: {
				type: "string",
				short: "n",
			},
			scope: {
				type: "string",
				short: "s",
			},
			dir: {
				type: "string",
				short: "d",
			},
			core: {
				type: "string",
			},
			author: {
				type: "string",
			},
			"no-github": {
				type: "boolean",
			},
			"no-e2e": {
				type: "boolean",
			},
			"no-install": {
				type: "boolean",
			},
			force: {
				type: "boolean",
				short: "f",
			},
			"dry-run": {
				type: "boolean",
			},
			json: {
				type: "boolean",
			},
			help: {
				type: "boolean",
				short: "h",
			},
		},
		strict: true,
		allowPositionals: false,
	});

	const rawVariant = values.variant as string | undefined;
	if (rawVariant && !isVariantId(rawVariant))
		throw new Error(`Unknown variant "${rawVariant}". Use a, b, c or d.`);

	return {
		variant: rawVariant as VariantId | undefined,
		name: values.name as string | undefined,
		scope: values.scope as string | undefined,
		dir: values.dir as string | undefined,
		core: values.core as string | undefined,
		author: values.author as string | undefined,
		github: !values["no-github"],
		e2e: !values["no-e2e"],
		install: !values["no-install"],
		force: Boolean(values.force),
		dryRun: Boolean(values["dry-run"]),
		json: Boolean(values.json),
		help: Boolean(values.help),
	};
}
