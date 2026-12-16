import { RelationTypes } from "@wxn0brp/db-core";
export type JoinClause = Record<string, string>;

export class JoinToRelationsEngine {
	private knownForeignKeys: Set<string> = new Set();

	constructor(
		private defaultDbKey: string,
		private tableDbMap?: Record<string, string>,
	) {}

	private identifyPkFk(
		left: string,
		right: string,
		mainTable: string,
		knownFks: Set<string>,
	): {
		pk: string;
		fk: string;
	} {
		const [leftTable, leftField] = left.split(".");
		const [rightTable, rightField] = right.split(".");

		if (leftTable === mainTable)
			return {
				pk: left,
				fk: right,
			};
		else if (rightTable === mainTable)
			return {
				pk: right,
				fk: left,
			};

		if (knownFks.has(left))
			return {
				pk: right,
				fk: left,
			};
		else if (knownFks.has(right))
			return {
				pk: left,
				fk: right,
			};

		// If either of the above conditions are met, use a heuristic: set pk to the field named "id" or "_id"
		if (leftField === "id" || leftField === "_id") {
			return {
				pk: left,
				fk: right,
			};
		} else if (rightField === "id" || rightField === "_id") {
			return {
				pk: right,
				fk: left,
			};
		}

		// If still unsure, throw an error
		throw new Error(
			`Cannot determine pk/fk from condition: "${left} = ${right}"`,
		);
	}

	public buildRelations(
		joinClauses: JoinClause,
		mainTable: string,
		tableMap?: Record<string, string>,
	): RelationTypes.Relation {
		const relations: RelationTypes.Relation = {};
		const knownFks = new Set(this.knownForeignKeys);

		for (const [alias, condition] of Object.entries(joinClauses)) {
			let resolved:
				| {
						pk: string;
						fk: string;
				  }
				| undefined;
			for (const pair of condition.split(/\s+AND\s+/i)) {
				const [left, right] = pair.split(/\s*=\s*/);
				if (!left || !right) continue;
				try {
					resolved = this.identifyPkFk(left, right, mainTable, knownFks);
					break;
				} catch {
					// Try the next ON equality when this pair cannot identify pk/fk.
				}
			}
			if (!resolved) {
				throw new Error(
					`Cannot determine pk/fk from condition: "${condition}"`,
				);
			}
			const { pk, fk } = resolved;

			const [pkTable, pkField] = pk.split(".");
			const [fkTable, fkField] = fk.split(".");

			knownFks.add(fk);

			const joinedTable = tableMap?.[fkTable] || fkTable;
			const dbKey = this.tableDbMap?.[joinedTable] || this.defaultDbKey;

			relations[alias] = {
				type: "1n",
				path: [
					dbKey,
					joinedTable,
				],
				pk: pkField,
				fk: fkField,
				as: alias,
			};
		}

		this.knownForeignKeys = knownFks;

		return relations;
	}
}
