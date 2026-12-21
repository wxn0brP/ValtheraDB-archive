export function convertResultToArray(result: unknown[] | unknown | null) {
	if (result === null) return [];
	if (Array.isArray(result)) return result;
	return [
		result,
	];
}
