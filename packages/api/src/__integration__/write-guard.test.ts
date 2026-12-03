import { room } from "@sapphire2/db/schema/room";
import { eq, type SQL, sql } from "drizzle-orm";
import { describe, expect } from "vitest";
import { CONCURRENT_CHANGE_MESSAGE } from "../concurrent-change";
import { casUpdate, guardStatement, runGuardedBatch } from "../lib/write-guard";
import { type ApiFixture, test } from "./test-fixture";

const ROOM_ID = "room-1";

async function seedRoom(api: ApiFixture) {
	await api.db.insert(room).values({
		id: ROOM_ID,
		name: "Before",
		updatedAt: new Date("2026-09-05T00:00:00.000Z"),
		userId: "alice",
	});
}

function rename(api: ApiFixture, name: string, id = ROOM_ID) {
	return api.db.update(room).set({ name }).where(eq(room.id, id));
}

async function roomName(api: ApiFixture) {
	const [row] = await api.db
		.select({ name: room.name })
		.from(room)
		.where(eq(room.id, ROOM_ID));
	return row?.name;
}

describe("write guard", () => {
	test("a false or NULL precondition rolls the whole batch back as CONFLICT", async ({
		api,
	}) => {
		await seedRoom(api);
		const failing: SQL[] = [sql`0`, sql`NULL`];
		for (const condition of failing) {
			// biome-ignore lint/performance/noAwaitInLoops: Each rollback must be checked before the next batch.
			await expect(
				runGuardedBatch(api.db, [
					rename(api, "After"),
					guardStatement(api.db, "test", condition),
				])
			).rejects.toMatchObject({
				code: "CONFLICT",
				message: CONCURRENT_CHANGE_MESSAGE,
			});
			expect(await roomName(api)).toBe("Before");
		}
		await runGuardedBatch(api.db, [
			guardStatement(api.db, "test", sql`1`),
			rename(api, "After"),
		]);
		expect(await roomName(api)).toBe("After");
	});

	test("casUpdate fails the batch when the guarded write matched nothing or another row count than expected", async ({
		api,
	}) => {
		await seedRoom(api);
		await expect(
			runGuardedBatch(api.db, [
				rename(api, "After"),
				...casUpdate(api.db, "test", rename(api, "Ghost", "missing")),
			])
		).rejects.toMatchObject({ code: "CONFLICT" });
		await expect(
			runGuardedBatch(
				api.db,
				casUpdate(api.db, "test", rename(api, "After"), 2)
			)
		).rejects.toMatchObject({ code: "CONFLICT" });
		expect(await roomName(api)).toBe("Before");
		await runGuardedBatch(
			api.db,
			casUpdate(api.db, "test", rename(api, "After"))
		);
		expect(await roomName(api)).toBe("After");
	});

	test("a foreign-key failure inside a guarded batch rolls back as CONFLICT", async ({
		api,
	}) => {
		await seedRoom(api);
		await expect(
			runGuardedBatch(api.db, [
				rename(api, "After"),
				api.db.insert(room).values({
					id: "room-2",
					name: "Orphan",
					updatedAt: new Date("2026-09-05T00:00:00.000Z"),
					userId: "deleted-user",
				}),
			])
		).rejects.toMatchObject({
			code: "CONFLICT",
			message: CONCURRENT_CHANGE_MESSAGE,
		});
		expect(await roomName(api)).toBe("Before");
	});
});
