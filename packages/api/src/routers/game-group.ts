import { DEFAULT_GAME_GROUPS } from "@sapphire2/db/constants/game-variants";
import { gameGroup } from "@sapphire2/db/schema/game-group";
import { gameLineupGroup } from "@sapphire2/db/schema/game-lineup";
import { gameVariant } from "@sapphire2/db/schema/game-variant";
import {
	cashRuleStake,
	tournamentRuleLevel,
	tournamentRuleLevelStake,
} from "@sapphire2/db/schema/rule";
import { anteTypeSchema } from "@sapphire2/db/schemas/game";
import { idSchema } from "@sapphire2/db/schemas/id";
import { TRPCError } from "@trpc/server";
import {
	and,
	eq,
	exists,
	getTableColumns,
	isNotNull,
	isNull,
	notExists,
	sql,
} from "drizzle-orm";
import z from "zod";
import { CONCURRENT_CHANGE_MESSAGE } from "../concurrent-change";
import { protectedProcedure, router } from "../index";
import { validateEntityOwnership } from "../lib/ownership";
import {
	cashRuleRootIds,
	collectUnreachableRules,
	tournamentRuleRootIds,
} from "../services/rule-collection";
import { seedDefaultGameData } from "../services/seed-game-data";
import {
	compareBuiltinFirst,
	type Db,
	gameMasterListInputSchema,
	runLabelWrite,
} from "./_game-masters";

const labelSchema = z.string().trim().min(1).max(30);
const blindLabelSchema = z.string().trim().min(1).max(20).nullish();
const BLIND_FIELDS = [1, 2, 3] as const;
type BlindField = (typeof BLIND_FIELDS)[number];

interface BlindState {
	blind1Label: string | null;
	blind1Required: boolean;
	blind2Label: string | null;
	blind2Required: boolean;
	blind3Label: string | null;
	blind3Required: boolean;
}

function assertRequiredFieldsLabeled(state: BlindState): void {
	for (const field of BLIND_FIELDS) {
		if (
			state[`blind${field}Required`] &&
			state[`blind${field}Label`] === null
		) {
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: `Blind ${field} needs a label to be required`,
			});
		}
	}
}

function noStoredStakeValues(
	db: Db,
	userId: string,
	groupId: string,
	field: BlindField
) {
	return [
		notExists(
			db
				.select({ id: gameLineupGroup.id })
				.from(cashRuleStake)
				.innerJoin(
					gameLineupGroup,
					and(
						eq(gameLineupGroup.id, cashRuleStake.lineupGroupId),
						eq(gameLineupGroup.userId, cashRuleStake.userId)
					)
				)
				.where(
					and(
						eq(gameLineupGroup.gameGroupId, groupId),
						eq(gameLineupGroup.userId, gameGroup.userId),
						isNotNull(cashRuleStake[`blind${field}`]),
						sql`${cashRuleStake.ruleId} IN (${cashRuleRootIds(userId)})`
					)
				)
		),
		notExists(
			db
				.select({ id: gameLineupGroup.id })
				.from(tournamentRuleLevelStake)
				.innerJoin(
					gameLineupGroup,
					and(
						eq(gameLineupGroup.id, tournamentRuleLevelStake.lineupGroupId),
						eq(gameLineupGroup.userId, tournamentRuleLevelStake.userId)
					)
				)
				.innerJoin(
					tournamentRuleLevel,
					and(
						eq(tournamentRuleLevel.id, tournamentRuleLevelStake.levelId),
						eq(tournamentRuleLevel.userId, tournamentRuleLevelStake.userId)
					)
				)
				.where(
					and(
						eq(gameLineupGroup.gameGroupId, groupId),
						eq(gameLineupGroup.userId, gameGroup.userId),
						isNotNull(tournamentRuleLevelStake[`blind${field}`]),
						sql`${tournamentRuleLevel.ruleId} IN (${tournamentRuleRootIds(userId)})`
					)
				)
		),
	];
}

const BUILTIN_ORDER: Map<string, number> = new Map(
	DEFAULT_GAME_GROUPS.map((g, index) => [g.key, index])
);

const compareGroups = compareBuiltinFirst(BUILTIN_ORDER);

function groupReferences(db: Db) {
	return [
		db
			.select({ id: gameVariant.id })
			.from(gameVariant)
			.where(
				and(
					eq(gameVariant.groupId, gameGroup.id),
					eq(gameVariant.userId, gameGroup.userId)
				)
			),
		db
			.select({ id: gameLineupGroup.id })
			.from(gameLineupGroup)
			.where(
				and(
					eq(gameLineupGroup.gameGroupId, gameGroup.id),
					eq(gameLineupGroup.userId, gameGroup.userId)
				)
			),
	] as const;
}

function selectOwnedGroups(db: Db, userId: string) {
	const [variants, lineupGroups] = groupReferences(db);
	return db
		.select({
			...getTableColumns(gameGroup),
			isReferenced:
				sql<boolean>`(${exists(variants)} OR ${exists(lineupGroups)})`.mapWith(
					Boolean
				),
		})
		.from(gameGroup)
		.where(eq(gameGroup.userId, userId));
}

async function selectGroup(db: Db, userId: string, id: string) {
	const [found] = await db
		.select()
		.from(gameGroup)
		.where(and(eq(gameGroup.id, id), eq(gameGroup.userId, userId)));
	return found;
}

export const gameGroupListInputSchema = gameMasterListInputSchema();

export const gameGroupCreateInputSchema = z.strictObject({
	blind1Label: blindLabelSchema,
	blind1Required: z.boolean().optional(),
	blind2Label: blindLabelSchema,
	blind2Required: z.boolean().optional(),
	blind3Label: blindLabelSchema,
	blind3Required: z.boolean().optional(),
	fixedAnteType: anteTypeSchema.nullable().optional(),
	label: labelSchema,
});

export const gameGroupUpdateInputSchema = z.strictObject({
	blind1Label: blindLabelSchema,
	blind1Required: z.boolean().optional(),
	blind2Label: blindLabelSchema,
	blind2Required: z.boolean().optional(),
	blind3Label: blindLabelSchema,
	blind3Required: z.boolean().optional(),
	fixedAnteType: anteTypeSchema.nullable().optional(),
	id: idSchema,
	label: labelSchema.optional(),
});

export const gameGroupIdInputSchema = z.strictObject({ id: idSchema });

export const gameGroupRouter = router({
	archive: protectedProcedure
		.input(gameGroupIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			await validateEntityOwnership(ctx.db, "gameGroup", input.id, userId);
			const now = new Date();
			const updated = await ctx.db
				.update(gameGroup)
				.set({ archivedAt: now, updatedAt: now })
				.where(
					and(
						eq(gameGroup.id, input.id),
						eq(gameGroup.userId, userId),
						notExists(
							ctx.db
								.select({ id: gameVariant.id })
								.from(gameVariant)
								.where(
									and(
										eq(gameVariant.groupId, gameGroup.id),
										eq(gameVariant.userId, gameGroup.userId),
										isNull(gameVariant.archivedAt)
									)
								)
						)
					)
				)
				.returning({ id: gameGroup.id });
			if (updated.length === 0) {
				throw new TRPCError({
					code: "CONFLICT",
					message:
						"This game group still has active game variants; archive them first",
				});
			}
			return await selectGroup(ctx.db, userId, input.id);
		}),

	create: protectedProcedure
		.input(gameGroupCreateInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const id = crypto.randomUUID();
			const blinds: BlindState = {
				blind1Label: input.blind1Label ?? null,
				blind1Required: input.blind1Required ?? false,
				blind2Label: input.blind2Label ?? null,
				blind2Required: input.blind2Required ?? false,
				blind3Label: input.blind3Label ?? null,
				blind3Required: input.blind3Required ?? false,
			};
			assertRequiredFieldsLabeled(blinds);
			await seedDefaultGameData(ctx.db, userId);
			await runLabelWrite(ctx.db, "game group", userId, input.label, () =>
				ctx.db.insert(gameGroup).values({
					builtinKey: null,
					fixedAnteType: input.fixedAnteType ?? null,
					id,
					label: input.label,
					userId,
					...blinds,
					updatedAt: new Date(),
				})
			);
			return await selectGroup(ctx.db, userId, id);
		}),

	delete: protectedProcedure
		.input(gameGroupIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			await validateEntityOwnership(ctx.db, "gameGroup", input.id, userId);
			await collectUnreachableRules(ctx.db, userId);
			const deleted = await ctx.db
				.delete(gameGroup)
				.where(
					and(
						eq(gameGroup.id, input.id),
						eq(gameGroup.userId, userId),
						...groupReferences(ctx.db).map((reference) => notExists(reference))
					)
				)
				.returning({ id: gameGroup.id });
			if (deleted.length === 0) {
				throw new TRPCError({
					code: "CONFLICT",
					message: "This game group is in use; archive it instead",
				});
			}
			return { success: true as const };
		}),
	list: protectedProcedure
		.input(gameGroupListInputSchema)
		.query(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			let rows = await selectOwnedGroups(ctx.db, userId);
			if (rows.length === 0) {
				await seedDefaultGameData(ctx.db, userId);
				rows = await selectOwnedGroups(ctx.db, userId);
			}
			return rows
				.filter((row) => input?.includeArchived || row.archivedAt === null)
				.sort(compareGroups);
		}),

	restore: protectedProcedure
		.input(gameGroupIdInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			await validateEntityOwnership(ctx.db, "gameGroup", input.id, userId);
			await ctx.db
				.update(gameGroup)
				.set({ archivedAt: null, updatedAt: new Date() })
				.where(and(eq(gameGroup.id, input.id), eq(gameGroup.userId, userId)));
			return await selectGroup(ctx.db, userId, input.id);
		}),

	update: protectedProcedure
		.input(gameGroupUpdateInputSchema)
		.mutation(async ({ ctx, input }) => {
			const userId = ctx.session.user.id;
			const found = await validateEntityOwnership(
				ctx.db,
				"gameGroup",
				input.id,
				userId
			);

			const blinds: BlindState = {
				blind1Label:
					input.blind1Label === undefined
						? found.blind1Label
						: input.blind1Label,
				blind1Required: input.blind1Required ?? found.blind1Required,
				blind2Label:
					input.blind2Label === undefined
						? found.blind2Label
						: input.blind2Label,
				blind2Required: input.blind2Required ?? found.blind2Required,
				blind3Label:
					input.blind3Label === undefined
						? found.blind3Label
						: input.blind3Label,
				blind3Required: input.blind3Required ?? found.blind3Required,
			};
			assertRequiredFieldsLabeled(blinds);
			const clearedFields = BLIND_FIELDS.filter(
				(field) =>
					found[`blind${field}Label`] !== null &&
					blinds[`blind${field}Label`] === null
			);

			const updated = await runLabelWrite(
				ctx.db,
				"game group",
				userId,
				input.label,
				() =>
					ctx.db
						.update(gameGroup)
						.set({
							...(input.label === undefined ? {} : { label: input.label }),
							...(input.fixedAnteType === undefined
								? {}
								: { fixedAnteType: input.fixedAnteType }),
							...blinds,
							updatedAt: new Date(),
						})
						.where(
							and(
								eq(gameGroup.id, input.id),
								eq(gameGroup.userId, userId),
								...BLIND_FIELDS.flatMap((field) => [
									sql`${gameGroup[`blind${field}Label`]} IS ${found[`blind${field}Label`]}`,
									eq(
										gameGroup[`blind${field}Required`],
										found[`blind${field}Required`]
									),
								]),
								...clearedFields.flatMap((field) =>
									noStoredStakeValues(ctx.db, userId, input.id, field)
								)
							)
						)
						.returning({ id: gameGroup.id })
			);
			if (updated.length === 0) {
				const current = await validateEntityOwnership(
					ctx.db,
					"gameGroup",
					input.id,
					userId
				);
				throw new TRPCError({
					code: "CONFLICT",
					message: BLIND_FIELDS.every(
						(field) =>
							current[`blind${field}Label`] === found[`blind${field}Label`] &&
							current[`blind${field}Required`] ===
								found[`blind${field}Required`]
					)
						? "A ring game, tournament or entry rule still has a value in a blind field whose label you are removing; save those rules without the value first"
						: CONCURRENT_CHANGE_MESSAGE,
				});
			}
			return await selectGroup(ctx.db, userId, input.id);
		}),
});
