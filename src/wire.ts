import { ErrorCodes, isValtheraError } from "@wxn0brp/db-core";
import type { FFResponse } from "@wxn0brp/falcon-frame";

export enum Codes {
	INVALID_DB = "Invalid data center.",
	TYPE_REQ = "type is required",
	INVALID_TYPE = "invalid type",
	ACCESS_DENIED = "access denied",
	QUERY_REQ = "query is required",
	QUERY_REQ_OBJ = "query must be an object",
	COLLECTION_REQ = "collection is required",
	INVALID_COLLECTION = "invalid collection",
	COLLECTIONS_REQ = "collections is required",
	TRANSACTION_REQ = "transaction is required",
	INVALID_TRANSACTION = "invalid or expired transaction",
	COLLECTION_NOT_IN_TRANSACTION = "collection is not part of the transaction",
}

export class Response {
	err: boolean;
	result?: any;
	msg?: Codes | string;
	code?: number;
	errorCode?: string;
	suggestion?: string;
	context?: Record<string, unknown>;

	e(msg: Codes | string, code: number = 400) {
		this.err = true;
		this.msg = msg;
		this.code = code;
		this.errorCode = ErrorCodes.QUERY_INVALID;
		return this;
	}

	r(result: any) {
		this.err = false;
		this.result = result;
		return this;
	}

	error(err: unknown, code: number = 500) {
		this.err = true;
		this.msg = (err as any)?.message ?? String(err);
		this.code = code;
		if (isValtheraError(err)) {
			this.errorCode = err.code;
			this.suggestion = err.suggestion;
			this.context = err.context;
		}
		return this;
	}

	ff(res: FFResponse) {
		const response: any = {
			err: this.err,
		};
		if (this.code) res.status(this.code);
		if (this.msg) response.msg = this.msg;
		if (this.errorCode) response.code = this.errorCode;
		if (this.suggestion) response.suggestion = this.suggestion;
		if (this.context) response.context = this.context;
		if (this.result !== undefined) response.result = this.result;
		return res.json(response);
	}
}

export interface ErrorWire {
	err: true;
	msg: string;
	code?: string;
	suggestion?: string;
	context?: Record<string, unknown>;
}

export function errorWire(err: unknown): ErrorWire {
	const response: ErrorWire = {
		err: true,
		msg: (err as any)?.message ?? String(err),
	};
	if (isValtheraError(err)) {
		response.code = err.code;
		response.suggestion = err.suggestion;
		response.context = err.context;
	}
	return response;
}
