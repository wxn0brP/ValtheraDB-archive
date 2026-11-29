#!/usr/bin/env bun
import { run } from "./run";

run().catch(err => {
	console.error(err instanceof Error ? err.message : String(err));
	process.exit(1);
});
