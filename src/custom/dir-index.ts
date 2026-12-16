export async function onAfterAdd(action: any) {
	await action.createIndex("posts");
}
