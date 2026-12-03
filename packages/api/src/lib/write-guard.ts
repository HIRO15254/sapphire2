import type { Database } from "@sapphire2/db";
import { writeGuard } from "@sapphire2/db/schema/write-guard";
import { TRPCError } from "@trpc/server";
import { type SQL, sql } from "drizzle-orm";
import { CONCURRENT_CHANGE_MESSAGE } from "../concurrent-change";
import { type BatchStatement, runBatch } from "./batch";
import { isForeignKeyConstraintError, isWriteGuardError } from "./db-errors";

export function guardStatement(
	db: Database,
	name: string,
	condition: SQL
): BatchStatement {
	return db
		.insert(writeGuard)
		.select(sql`SELECT ${name} WHERE NOT coalesce((${condition}), 0)`);
}

function changedRowsGuardStatement(
	db: Database,
	name: string,
	expectedRows: number | null
): BatchStatement {
	return db
		.insert(writeGuard)
		.select(
			expectedRows === null
				? sql`SELECT ${name} WHERE changes() = 0`
				: sql`SELECT ${name} WHERE changes() <> ${expectedRows}`
		);
}

export function casUpdate(
	db: Database,
	name: string,
	statement: BatchStatement,
	expectedRows: number | null = null
): [BatchStatement, BatchStatement] {
	return [statement, changedRowsGuardStatement(db, name, expectedRows)];
}

export async function withWriteGuardConflict<T>(
	run: () => Promise<T>,
	message = CONCURRENT_CHANGE_MESSAGE
): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (isWriteGuardError(error) || isForeignKeyConstraintError(error)) {
			// biome-ignore lint/style/useErrorCause: TRPCError receives the original error in its cause option.
			throw new TRPCError({ cause: error, code: "CONFLICT", message });
		}
		throw error;
	}
}

export function runGuardedBatch(
	db: Database,
	statements: BatchStatement[],
	message = CONCURRENT_CHANGE_MESSAGE
): Promise<void> {
	return withWriteGuardConflict(() => runBatch(db, statements), message);
}

export function guardedBatch<
	T extends Readonly<[BatchStatement, ...BatchStatement[]]>,
>(db: Database, statements: T, message = CONCURRENT_CHANGE_MESSAGE) {
	return withWriteGuardConflict(() => db.batch(statements), message);
}
