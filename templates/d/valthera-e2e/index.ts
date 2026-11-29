import { DbSpec___pascal___ } from "../src/action";

const TEST_DIR = "/tmp/valthera-e2e-___name___-test";

export default async () => {
	const actions = new DbSpec___pascal___({
		path: TEST_DIR,
	});
	await actions.init();
	actions._inited = true;
	return actions;
};
