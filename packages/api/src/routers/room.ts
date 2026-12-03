import { room } from "@sapphire2/db/schema/room";
import { idSchema } from "@sapphire2/db/schemas/id";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, isNull, not, sql } from "drizzle-orm";
import z from "zod";
import { protectedProcedure, router } from "../index";
import { memoSchema } from "../lib/master-input-schemas";
import { validateEntityOwnership } from "../lib/ownership";

function coordinatesPaired(value: {
	latitude?: number | null;
	longitude?: number | null;
}): boolean {
	return (
		(value.latitude === undefined) === (value.longitude === undefined) &&
		(value.latitude === null) === (value.longitude === null)
	);
}

const COORDINATES_PAIRED_ISSUE = {
	message: "latitude and longitude must be set or cleared together",
	path: ["longitude"],
};

const roomIsReferenced = () =>
	sql<boolean>`(EXISTS (SELECT 1 FROM entry WHERE entry.room_id = room.id AND entry.user_id = room.user_id) OR EXISTS (SELECT 1 FROM ring_game WHERE ring_game.room_id = room.id AND ring_game.user_id = room.user_id) OR EXISTS (SELECT 1 FROM tournament WHERE tournament.room_id = room.id AND tournament.user_id = room.user_id))`;

function requireOwnedRoom(updated: typeof room.$inferSelect | undefined) {
	if (!updated) {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "You do not own this room",
		});
	}
	return updated;
}

export const roomIdInputSchema = z.strictObject({ id: idSchema });

export const roomListInputSchema = z
	.strictObject({ includeArchived: z.boolean().optional() })
	.optional();

export const roomCreateInputSchema = z
	.strictObject({
		latitude: z.number().min(-90).max(90).nullable().optional(),
		longitude: z.number().min(-180).max(180).nullable().optional(),
		memo: memoSchema.optional(),
		name: z.string().trim().min(1).max(100),
	})
	.refine(coordinatesPaired, COORDINATES_PAIRED_ISSUE);

export const roomUpdateInputSchema = z
	.strictObject({
		id: idSchema,
		latitude: z.number().min(-90).max(90).nullable().optional(),
		longitude: z.number().min(-180).max(180).nullable().optional(),
		memo: memoSchema.nullable().optional(),
		name: z.string().trim().min(1).max(100).optional(),
	})
	.refine(coordinatesPaired, COORDINATES_PAIRED_ISSUE);

export const roomRouter = router({
	archive: protectedProcedure
		.input(roomIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const now = new Date();
			const [updated] = await ctx.db
				.update(room)
				.set({ archivedAt: now, updatedAt: now })
				.where(and(eq(room.id, input.id), eq(room.userId, userId)))
				.returning();
			return requireOwnedRoom(updated);
		}),

	create: protectedProcedure
		.input(roomCreateInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const id = crypto.randomUUID();
			await ctx.db.insert(room).values({
				id,
				latitude: input.latitude ?? null,
				longitude: input.longitude ?? null,
				memo: input.memo ?? null,
				name: input.name,
				updatedAt: new Date(),
				userId,
			});
			const [created] = await ctx.db.select().from(room).where(eq(room.id, id));
			return created;
		}),

	delete: protectedProcedure
		.input(roomIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			await validateEntityOwnership(ctx.db, "room", input.id, userId);

			const deleted = await ctx.db
				.delete(room)
				.where(
					and(
						eq(room.id, input.id),
						eq(room.userId, userId),
						not(roomIsReferenced())
					)
				)
				.returning({ id: room.id });
			if (deleted.length === 0) {
				throw new TRPCError({
					code: "CONFLICT",
					message:
						"This room is referenced by sessions or games. Archive the room instead of deleting it.",
				});
			}
			return { success: true };
		}),

	getById: protectedProcedure
		.input(roomIdInputSchema)
		.query(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const [found] = await ctx.db
				.select()
				.from(room)
				.where(and(eq(room.id, input.id), eq(room.userId, userId)));
			if (!found) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message: "You do not own this room",
				});
			}
			return found;
		}),
	list: protectedProcedure
		.input(roomListInputSchema)
		.query(({ ctx, input }) => {
			const userId = ctx.session.user.id;
			return ctx.db
				.select({
					archivedAt: room.archivedAt,
					createdAt: room.createdAt,
					id: room.id,
					isFavorite: room.isFavorite,
					isReferenced: roomIsReferenced().mapWith(Boolean),
					latitude: room.latitude,
					longitude: room.longitude,
					memo: room.memo,
					name: room.name,
					ringGameCount: sql<number>`(SELECT COUNT(*) FROM ring_game WHERE ring_game.room_id = room.id AND ring_game.user_id = room.user_id AND ring_game.archived_at IS NULL)`,
					tournamentCount: sql<number>`(SELECT COUNT(*) FROM tournament WHERE tournament.room_id = room.id AND tournament.user_id = room.user_id AND tournament.archived_at IS NULL)`,
					updatedAt: room.updatedAt,
					userId: room.userId,
				})
				.from(room)
				.where(
					and(
						eq(room.userId, userId),
						input?.includeArchived ? undefined : isNull(room.archivedAt)
					)
				)
				.orderBy(desc(room.isFavorite), asc(room.createdAt));
		}),

	restore: protectedProcedure
		.input(roomIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const [updated] = await ctx.db
				.update(room)
				.set({ archivedAt: null, updatedAt: new Date() })
				.where(and(eq(room.id, input.id), eq(room.userId, userId)))
				.returning();
			return requireOwnedRoom(updated);
		}),

	toggleFavorite: protectedProcedure
		.input(roomIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;

			const [updated] = await ctx.db
				.update(room)
				.set({ isFavorite: sql`NOT ${room.isFavorite}`, updatedAt: new Date() })
				.where(and(eq(room.id, input.id), eq(room.userId, userId)))
				.returning();
			return requireOwnedRoom(updated);
		}),

	update: protectedProcedure
		.input(roomUpdateInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;

			const [updated] = await ctx.db
				.update(room)
				.set({
					...(input.name === undefined ? {} : { name: input.name }),
					...(input.memo === undefined ? {} : { memo: input.memo }),
					...(input.latitude === undefined ? {} : { latitude: input.latitude }),
					...(input.longitude === undefined
						? {}
						: { longitude: input.longitude }),
					updatedAt: new Date(),
				})
				.where(and(eq(room.id, input.id), eq(room.userId, userId)))
				.returning();
			return requireOwnedRoom(updated);
		}),
});
