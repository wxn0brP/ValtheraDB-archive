import { rm } from "node:fs/promises";
import { DbStorage___pascal___ } from "../src/action";

const TEST_DIR = "/tmp/valthera-e2e-___name___-test";

export default async () => {
	await rm(TEST_DIR, {
		recursive: true,
		force: true,
	});

	const actions = new DbStorage___pascal___({
		folder: TEST_DIR,
	});
	await actions.init();
	actions._inited = true;
	return actions;
};
