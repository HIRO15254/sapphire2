import { asset } from "@sapphire2/db/schema/asset";
import { entryTag } from "@sapphire2/db/schema/entry-tag";
import { filterPreset } from "@sapphire2/db/schema/filter-preset";
import { room } from "@sapphire2/db/schema/room";
import { tournamentTag } from "@sapphire2/db/schema/tournament-tag";
import {
	type FilterPresetPayload,
	type FilterPresetScreenKey,
	filterPresetScreenKeySchema,
	payloadSchemaForScreenKey,
	presetNameSchema,
} from "@sapphire2/db/schemas/filter-preset";
import { idSchema } from "@sapphire2/db/schemas/id";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import z from "zod";
import { protectedProcedure, router } from "../index";
import { selectInChunks } from "../lib/batch";
import { isFilterPresetNameConflictError } from "../lib/db-errors";
import {
	validateEntityOwnership,
	validateTagsOwnership,
} from "../lib/ownership";
import { casUpdate, guardStatement, runGuardedBatch } from "../lib/write-guard";

type Db = Parameters<
	Parameters<typeof protectedProcedure.query>[0]
>[0]["ctx"]["db"];

const NAME_CONFLICT_MESSAGE = "You already have a filter preset with this name";
const FORBIDDEN_MESSAGE = "You do not own this filter preset";

const createInputSchema = z.discriminatedUnion("screenKey", [
	z.strictObject({
		name: presetNameSchema,
		payload: payloadSchemaForScreenKey("sessions"),
		screenKey: z.literal("sessions"),
	}),
	z.strictObject({
		name: presetNameSchema,
		payload: payloadSchemaForScreenKey("statistics"),
		screenKey: z.literal("statistics"),
	}),
]);

const updatePayloadSchema = z.union([
	payloadSchemaForScreenKey("sessions"),
	payloadSchemaForScreenKey("statistics"),
]);

function payloadSchemaForStoredScreenKey(screenKey: string) {
	return screenKey === "sessions"
		? payloadSchemaForScreenKey("sessions")
		: payloadSchemaForScreenKey("statistics");
}

async function validatePayloadOwnership(
	db: Db,
	userId: string,
	payload: FilterPresetPayload
): Promise<void> {
	if (payload.roomId !== undefined) {
		await validateEntityOwnership(db, "room", payload.roomId, userId);
	}
	if (payload.assetId !== undefined) {
		await validateEntityOwnership(db, "asset", payload.assetId, userId);
	}
	if (payload.baseAssetId !== undefined) {
		const base = await validateEntityOwnership(
			db,
			"asset",
			payload.baseAssetId,
			userId
		);
		if (base.kind !== "currency") {
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Base asset must be a currency",
			});
		}
	}
	await validateTagsOwnership(db, entryTag, payload.entryTagIds, userId);
	await validateTagsOwnership(
		db,
		tournamentTag,
		payload.tournamentTagIds,
		userId
	);
}

interface OwnedReferences {
	assetKinds: Map<string, string>;
	entryTagIds: Set<string>;
	roomIds: Set<string>;
	tournamentTagIds: Set<string>;
}

async function selectOwnedIds(
	db: Db,
	table: typeof entryTag | typeof tournamentTag | typeof room,
	userId: string,
	ids: string[]
): Promise<Set<string>> {
	const rows = await selectInChunks(
		[...new Set(ids)],
		(chunk) =>
			db
				.select({ id: table.id })
				.from(table)
				.where(and(eq(table.userId, userId), inArray(table.id, chunk))),
		1
	);
	return new Set(rows.map((row) => row.id));
}

async function loadOwnedReferences(
	db: Db,
	userId: string,
	payloads: FilterPresetPayload[]
): Promise<OwnedReferences> {
	const assetIds = [
		...new Set(
			payloads.flatMap((payload) =>
				[payload.assetId, payload.baseAssetId].filter(
					(id): id is string => id !== undefined
				)
			)
		),
	];
	const assets = await selectInChunks(
		assetIds,
		(chunk) =>
			db
				.select({ id: asset.id, kind: asset.kind })
				.from(asset)
				.where(and(eq(asset.userId, userId), inArray(asset.id, chunk))),
		1
	);
	return {
		assetKinds: new Map(assets.map((row) => [row.id, row.kind])),
		entryTagIds: await selectOwnedIds(
			db,
			entryTag,
			userId,
			payloads.flatMap((payload) => payload.entryTagIds ?? [])
		),
		roomIds: await selectOwnedIds(
			db,
			room,
			userId,
			payloads.flatMap((payload) => (payload.roomId ? [payload.roomId] : []))
		),
		tournamentTagIds: await selectOwnedIds(
			db,
			tournamentTag,
			userId,
			payloads.flatMap((payload) => payload.tournamentTagIds ?? [])
		),
	};
}

function withoutStaleReferences(
	payload: FilterPresetPayload,
	owned: OwnedReferences,
	screenKey: FilterPresetScreenKey
): FilterPresetPayload {
	const {
		assetId,
		baseAssetId,
		entryTagIds,
		roomId,
		tournamentTagIds,
		...rest
	} = payload;
	const liveEntryTagIds = entryTagIds?.filter((id) =>
		owned.entryTagIds.has(id)
	);
	const liveTournamentTagIds = tournamentTagIds?.filter((id) =>
		owned.tournamentTagIds.has(id)
	);
	const cleaned: FilterPresetPayload = {
		...rest,
		...(assetId !== undefined && owned.assetKinds.has(assetId)
			? { assetId }
			: {}),
		...(baseAssetId !== undefined &&
		owned.assetKinds.get(baseAssetId) === "currency"
			? { baseAssetId }
			: {}),
		...(liveEntryTagIds?.length ? { entryTagIds: liveEntryTagIds } : {}),
		...(roomId !== undefined && owned.roomIds.has(roomId) ? { roomId } : {}),
		...(liveTournamentTagIds?.length
			? { tournamentTagIds: liveTournamentTagIds }
			: {}),
	};
	const hasMode =
		cleaned.assetId !== undefined ||
		cleaned.valuation !== undefined ||
		cleaned.normalized === true;
	return screenKey === "statistics" && !hasMode
		? { ...cleaned, normalized: true }
		: cleaned;
}

async function assertNameAvailable(
	db: Db,
	userId: string,
	screenKey: string,
	name: string,
	excludeId?: string
): Promise<void> {
	const conflicting = await db
		.select({ id: filterPreset.id })
		.from(filterPreset)
		.where(
			and(
				eq(filterPreset.userId, userId),
				eq(filterPreset.screenKey, screenKey),
				sql`${filterPreset.name} = ${name} COLLATE NOCASE`,
				excludeId === undefined ? undefined : ne(filterPreset.id, excludeId)
			)
		)
		.limit(1);
	if (conflicting.length > 0) {
		throw new TRPCError({ code: "CONFLICT", message: NAME_CONFLICT_MESSAGE });
	}
}

export const filterPresetRouter = router({
	clearDefault: protectedProcedure
		.input(z.strictObject({ id: idSchema }))
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const [found] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			if (!found || found.userId !== userId) {
				throw new TRPCError({ code: "FORBIDDEN", message: FORBIDDEN_MESSAGE });
			}

			if (!found.isDefault) {
				await runGuardedBatch(ctx.db, [
					guardStatement(
						ctx.db,
						"filter-preset-default",
						sql`exists (
						select 1 from ${filterPreset}
						where ${filterPreset.id} = ${input.id}
						and ${filterPreset.userId} = ${userId}
						and ${filterPreset.isDefault} = 0
					)`
					),
				]);
				return found;
			}

			await runGuardedBatch(
				ctx.db,
				casUpdate(
					ctx.db,
					"filter-preset-default",
					ctx.db
						.update(filterPreset)
						.set({ isDefault: false, updatedAt: new Date() })
						.where(
							and(
								eq(filterPreset.id, input.id),
								eq(filterPreset.userId, userId)
							)
						)
				)
			);

			const [updated] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			return updated;
		}),

	create: protectedProcedure
		.input(createInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			await validatePayloadOwnership(ctx.db, userId, input.payload);

			await assertNameAvailable(ctx.db, userId, input.screenKey, input.name);

			const id = crypto.randomUUID();
			try {
				await ctx.db.insert(filterPreset).values({
					id,
					isDefault: false,
					name: input.name,
					payload: input.payload as FilterPresetPayload,
					screenKey: input.screenKey,
					updatedAt: new Date(),
					userId,
				});
			} catch (error) {
				if (isFilterPresetNameConflictError(error)) {
					// biome-ignore lint/style/useErrorCause: TRPCError receives the original error in its cause option.
					throw new TRPCError({
						cause: error,
						code: "CONFLICT",
						message: NAME_CONFLICT_MESSAGE,
					});
				}
				throw error;
			}

			const [created] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, id));
			return created;
		}),

	delete: protectedProcedure
		.input(z.strictObject({ id: idSchema }))
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const [found] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			if (!found || found.userId !== userId) {
				throw new TRPCError({ code: "FORBIDDEN", message: FORBIDDEN_MESSAGE });
			}
			await ctx.db
				.delete(filterPreset)
				.where(
					and(eq(filterPreset.id, input.id), eq(filterPreset.userId, userId))
				);
			return { success: true };
		}),
	list: protectedProcedure
		.input(z.strictObject({ screenKey: filterPresetScreenKeySchema }))
		.query(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const rows = await ctx.db
				.select()
				.from(filterPreset)
				.where(
					and(
						eq(filterPreset.userId, userId),
						eq(filterPreset.screenKey, input.screenKey)
					)
				)
				.orderBy(desc(filterPreset.isDefault), asc(filterPreset.createdAt));
			const presets = rows.map((row) => {
				const parsed = payloadSchemaForScreenKey(input.screenKey).safeParse(
					row.payload
				);
				if (!parsed.success) {
					throw new TRPCError({
						code: "INTERNAL_SERVER_ERROR",
						message: "Invalid stored filter preset payload",
					});
				}
				return { ...row, payload: parsed.data as FilterPresetPayload };
			});
			const owned = await loadOwnedReferences(
				ctx.db,
				userId,
				presets.map((preset) => preset.payload)
			);
			return presets.map((preset) => ({
				...preset,
				payload: withoutStaleReferences(preset.payload, owned, input.screenKey),
			}));
		}),

	setDefault: protectedProcedure
		.input(z.strictObject({ id: idSchema }))
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const [found] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			if (!found || found.userId !== userId) {
				throw new TRPCError({ code: "FORBIDDEN", message: FORBIDDEN_MESSAGE });
			}

			if (found.isDefault) {
				await runGuardedBatch(ctx.db, [
					guardStatement(
						ctx.db,
						"filter-preset-default",
						sql`exists (
						select 1 from ${filterPreset}
						where ${filterPreset.id} = ${input.id}
						and ${filterPreset.userId} = ${userId}
						and ${filterPreset.isDefault} = 1
					)`
					),
				]);
				return found;
			}

			await runGuardedBatch(ctx.db, [
				ctx.db
					.update(filterPreset)
					.set({ isDefault: false, updatedAt: new Date() })
					.where(
						and(
							eq(filterPreset.userId, userId),
							eq(filterPreset.screenKey, found.screenKey),
							ne(filterPreset.id, input.id)
						)
					),
				...casUpdate(
					ctx.db,
					"filter-preset-default",
					ctx.db
						.update(filterPreset)
						.set({ isDefault: true, updatedAt: new Date() })
						.where(
							and(
								eq(filterPreset.id, input.id),
								eq(filterPreset.userId, userId)
							)
						)
				),
			]);

			const [updated] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			return updated;
		}),

	update: protectedProcedure
		.input(
			z.strictObject({
				id: idSchema,
				name: presetNameSchema.optional(),
				payload: updatePayloadSchema.optional(),
			})
		)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const [found] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			if (!found || found.userId !== userId) {
				throw new TRPCError({ code: "FORBIDDEN", message: FORBIDDEN_MESSAGE });
			}

			let payload: FilterPresetPayload | undefined;
			if (input.payload !== undefined) {
				const schema = payloadSchemaForStoredScreenKey(found.screenKey);
				const parsed = schema.safeParse(input.payload);
				if (!parsed.success) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "Payload does not match this preset's screen",
					});
				}
				payload = parsed.data as FilterPresetPayload;
				await validatePayloadOwnership(ctx.db, userId, payload);
			}

			if (input.name !== undefined && input.name !== found.name) {
				await assertNameAvailable(
					ctx.db,
					userId,
					found.screenKey,
					input.name,
					input.id
				);
			}

			try {
				await ctx.db
					.update(filterPreset)
					.set({
						...(input.name === undefined ? {} : { name: input.name }),
						...(payload === undefined ? {} : { payload }),
						updatedAt: new Date(),
					})
					.where(
						and(eq(filterPreset.id, input.id), eq(filterPreset.userId, userId))
					);
			} catch (error) {
				if (isFilterPresetNameConflictError(error)) {
					// biome-ignore lint/style/useErrorCause: TRPCError receives the original error in its cause option.
					throw new TRPCError({
						cause: error,
						code: "CONFLICT",
						message: NAME_CONFLICT_MESSAGE,
					});
				}
				throw error;
			}

			const [updated] = await ctx.db
				.select()
				.from(filterPreset)
				.where(eq(filterPreset.id, input.id));
			return updated;
		}),
});
