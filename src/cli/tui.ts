import { checkbox, input, select } from "@inquirer/prompts";
import { assertValidName } from "../naming";
import type { Answers } from "../options";
import type { VariantId } from "../types";
import { VARIANT_LIST, variant } from "../variants";
import type { CliArgs } from "./args";

type Feature = "github" | "e2e" | "install";

export interface WizardResult {
	answers: Answers;
	install: boolean;
}

export function isInteractive() {
	return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function isCancel(err: unknown) {
	return err instanceof Error && err.name === "ExitPromptError";
}

function validateName(value: string) {
	try {
		assertValidName(value.trim());
		return true;
	} catch (err) {
		return (err as Error).message;
	}
}

export async function runWizard(args: CliArgs): Promise<WizardResult> {
	try {
		const variantId =
			args.variant ??
			(await select<VariantId>({
				message: "Adapter variant",
				choices: VARIANT_LIST.map(spec => ({
					value: spec.id,
					name: spec.label,
					description: spec.description,
				})),
			}));

		const name =
			args.name ??
			(await input({
				message: "Adapter name:",
				validate: validateName,
			}));

		const spec = variant(variantId);
		const defaultDir = `./db-${spec.kind}-${name}`;
		const dir =
			args.dir ??
			(await input({
				message: "Target directory",
				default: defaultDir,
			}));

		const features = await checkbox<Feature>({
			message: "Extras",
			choices: [
				{
					value: "github",
					name: "GitHub Actions workflow",
					description: "Build on push",
					checked: args.github,
				},
				{
					value: "e2e",
					name: "valthera-e2e suite",
					description: "Compliance tests",
					checked: args.e2e,
				},
				{
					value: "install",
					name: "Install dependencies",
					description: "Run bun install",
					checked: args.install,
				},
			],
			required: false,
		});

		return {
			answers: {
				variant: variantId,
				name,
				dir,
				github: features.includes("github"),
				e2e: features.includes("e2e"),
			},
			install: features.includes("install"),
		};
	} catch (err) {
		if (isCancel(err)) {
			console.log("Cancelled.");
			process.exit(0);
		}
		throw err;
	}
}
