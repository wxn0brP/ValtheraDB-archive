import { getArgs, printHelp } from "./cli/args";
import { printPlan, printReport, reportJson } from "./cli/output";
import { isInteractive, runWizard } from "./cli/tui";
import { writePlan } from "./generate";
import type { Answers } from "./options";
import { resolveOptions } from "./options";
import { packageMeta } from "./package-meta";
import { buildPlan } from "./plan";

export async function run(argv = process.argv.slice(2)) {
	const args = getArgs(argv);

	if (args.help) {
		printHelp();
		return;
	}

	let answers: Answers = {};
	let install = args.install && !args.json;

	const useWizard =
		isInteractive() && !args.json && !(args.variant && args.name);

	if (useWizard) {
		const wizard = await runWizard(args);
		answers = wizard.answers;
		install = wizard.install;
	} else {
		if (!args.variant)
			throw new Error(
				"Missing --variant. Use a, b, c or d (or run interactively).",
			);
		if (!args.name) throw new Error("Missing --name.");
	}

	const opts = resolveOptions(args, answers);
	const meta = packageMeta(opts);
	const plan = buildPlan(opts);

	if (args.dryRun) {
		if (args.json) console.log(reportJson(meta, plan));
		else printPlan(meta, plan);
		return;
	}

	const result = await writePlan(opts.dir, plan, {
		force: args.force,
	});

	if (args.json) {
		console.log(reportJson(meta, plan, result));
	} else {
		printReport(meta, result, install);
	}

	if (install) {
		console.log("");
		console.log("Running bun install...");
		const proc = Bun.spawn(
			[
				"bun",
				"install",
			],
			{
				cwd: result.dir,
				stdout: "inherit",
				stderr: "inherit",
			},
		);
		await proc.exited;
	}
}
