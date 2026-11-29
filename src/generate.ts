import { mkdir, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { FilePlan } from "./types";

export interface WriteResult {
	dir: string;
	files: string[];
}

export async function isEmptyDir(dir: string) {
	try {
		const entries = await readdir(dir);
		return entries.length === 0;
	} catch (err) {
		if (
			(
				err as {
					code?: string;
				}
			)?.code === "ENOENT"
		)
			return true;
		throw err;
	}
}

export async function writePlan(
	dir: string,
	plan: FilePlan[],
	opts: {
		force?: boolean;
	} = {},
): Promise<WriteResult> {
	const target = resolve(dir);

	if (!(await isEmptyDir(target)) && !opts.force)
		throw new Error(
			`Target directory "${dir}" is not empty. Use --force to overwrite.`,
		);

	const files: string[] = [];
	for (const file of plan) {
		const full = join(target, file.path);
		await mkdir(dirname(full), {
			recursive: true,
		});
		await Bun.write(full, file.content);
		files.push(full);
	}

	return {
		dir: target,
		files,
	};
}
