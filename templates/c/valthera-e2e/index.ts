import { DbStorage___pascal___ } from "../src/action";

const URI = process.env["VDB___pascal___URI"] ?? "";

export default async () => {
	const actions = new DbStorage___pascal___({
		uri: URI,
	});
	await actions.init();
	actions._inited = true;
	return actions;
};
