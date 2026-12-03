import type { Database } from "@sapphire2/db";
import {
	cardListMaxLength,
	HAND_ACTIONS,
	MAX_BOARD_CARDS,
	MAX_HAND_ACTIONS,
	MAX_HAND_BOARDS,
	MAX_HAND_MEMO_LENGTH,
	MAX_HAND_STREET,
	MAX_HAND_TABLE_SIZE,
	MAX_HOLE_CARDS,
	MAX_SEAT_POSITION,
	MIN_HAND_TABLE_SIZE,
} from "@sapphire2/db/constants/hand";
import { playSession } from "@sapphire2/db/schema/entry";
import { gameVariant } from "@sapphire2/db/schema/game-variant";
import {
	hand,
	handAction,
	handBoard,
	handSeat,
} from "@sapphire2/db/schema/hand";
import { handTag, handTagLink } from "@sapphire2/db/schema/hand-tag";
import { player } from "@sapphire2/db/schema/player";
import { anteTypeSchema } from "@sapphire2/db/schemas/game";
import { idSchema } from "@sapphire2/db/schemas/id";
import { MAX_LINKED_TAGS, tagIdsSchema } from "@sapphire2/db/schemas/tag-ids";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import z from "zod";
import {
	type BatchStatement,
	insertChunks,
	selectInChunks,
} from "../lib/batch";
import { decodeCursor, encodeCursor } from "../lib/cursor";
import { isForeignKeyConstraintError } from "../lib/db-errors";
import { pastInstantSchema } from "../lib/instant";
import { validateTagsOwnership } from "../lib/ownership";
import {
	casUpdate,
	guardedBatch,
	guardStatement,
	runGuardedBatch,
} from "../lib/write-guard";

export const MAX_HAND_PAGE_SIZE = 50;
export const DEFAULT_HAND_PAGE_SIZE = 20;

const CARD_PATTERN = "[2-9TJQKA][shdc]";

function cardListSchema(maxCards: number) {
	return z
		.string()
		.max(cardListMaxLength(maxCards))
		.regex(new RegExp(`^${CARD_PATTERN}(?: ${CARD_PATTERN})*$`, "u"))
		.refine((value) => {
			const cards = value.split(" ");
			return new Set(cards).size === cards.length;
		}, "A card appears more than once");
}

const chipsSchema = z.number().int().min(0);
const seatNumberSchema = z.number().int().min(0).max(MAX_SEAT_POSITION);
// NOTE(rule): api-data-integrity.md — a chip result is a signed win or loss.
const chipResultSchema = z.number().int();

export const handStakesSchema = z
	.object({
		ante: chipsSchema.optional(),
		anteType: anteTypeSchema.optional(),
		blind1: chipsSchema.optional(),
		blind2: chipsSchema.optional(),
		blind3: chipsSchema.optional(),
	})
	.strict();

const handContextFields = {
	buttonSeat: seatNumberSchema.nullable(),
	levelOrdinal: z.number().int().min(1).nullable(),
	stakes: handStakesSchema.nullable(),
	tableSize: z
		.number()
		.int()
		.min(MIN_HAND_TABLE_SIZE)
		.max(MAX_HAND_TABLE_SIZE)
		.nullable(),
	variantId: z.string().min(1).nullable(),
};

export const handAddInputSchema = z.strictObject({
	playSessionId: idSchema,
	...z.object(handContextFields).partial().shape,
	playedAt: pastInstantSchema.optional(),
});

const handSummaryFields = {
	boards: z.array(cardListSchema(MAX_BOARD_CARDS)).max(MAX_HAND_BOARDS),
	memo: z.string().max(MAX_HAND_MEMO_LENGTH).nullable(),
	pot: chipsSchema.nullable(),
	rake: chipsSchema.nullable(),
};

const handSeatSchema = z.strictObject({
	holeCards: cardListSchema(MAX_HOLE_CARDS).nullable(),
	net: chipResultSchema.nullable(),
	playerId: z.string().min(1).nullable(),
	seat: seatNumberSchema,
	showed: z.boolean(),
	startStack: chipsSchema.nullable(),
});

const tagReviewsSchema = z
	.array(
		z.strictObject({
			reviewedAt: pastInstantSchema.nullable(),
			tagId: z.string().min(1),
		})
	)
	.max(MAX_LINKED_TAGS)
	.refine(
		(reviews) =>
			new Set(reviews.map(({ tagId }) => tagId)).size === reviews.length,
		{ message: "tagReviews must not repeat a tag" }
	);

const handUpdateFields = {
	id: z.string().min(1),
	...handContextFields,
	tagIds: tagIdsSchema.optional(),
	tagReviews: tagReviewsSchema.optional(),
};

export const handSetTagsInputSchema = z.strictObject({
	id: z.string().min(1),
	tagIds: tagIdsSchema.optional(),
	tagReviews: tagReviewsSchema.optional(),
});

const handActionSchema = z.strictObject({
	action: z.enum(HAND_ACTIONS),
	allIn: z.boolean(),
	amount: chipsSchema.nullable(),
	seat: seatNumberSchema,
	street: z.number().int().min(0).max(MAX_HAND_STREET),
});

function checkShowedCards(
	seat: { holeCards: string | null; showed: boolean },
	ctx: z.RefinementCtx,
	path: (string | number)[]
): void {
	if (seat.showed && seat.holeCards === null) {
		ctx.addIssue({
			code: "custom",
			message: "A shown seat needs its hole cards",
			path: [...path, "holeCards"],
		});
	}
}

export const handUpdateInputSchema = z.discriminatedUnion("detail", [
	z.strictObject({
		...handUpdateFields,
		detail: z.literal("count"),
	}),
	z
		.strictObject({
			...handUpdateFields,
			detail: z.literal("summary"),
			...handSummaryFields,
			hero: handSeatSchema.extend({ playerId: z.string().min(1) }),
		})
		.superRefine((input, ctx) => {
			checkShowedCards(input.hero, ctx, ["hero"]);
		}),
	z
		.strictObject({
			...handUpdateFields,
			detail: z.literal("full"),
			...handSummaryFields,
			actions: z.array(handActionSchema).max(MAX_HAND_ACTIONS),
			seats: z
				.array(handSeatSchema)
				.min(1)
				.max(MAX_SEAT_POSITION + 1),
		})
		.superRefine((input, ctx) => {
			const seats = new Set(input.seats.map(({ seat }) => seat));
			for (const [index, seat] of input.seats.entries()) {
				checkShowedCards(seat, ctx, ["seats", index]);
			}
			if (seats.size !== input.seats.length) {
				ctx.addIssue({
					code: "custom",
					message: "A seat appears more than once",
					path: ["seats"],
				});
			}
			const playerIds = input.seats.flatMap(({ playerId }) =>
				playerId === null ? [] : [playerId]
			);
			if (new Set(playerIds).size !== playerIds.length) {
				ctx.addIssue({
					code: "custom",
					message: "A player sits in more than one seat",
					path: ["seats"],
				});
			}
			const shownSeats = new Set(
				input.seats.filter(({ showed }) => showed).map(({ seat }) => seat)
			);
			for (const [index, action] of input.actions.entries()) {
				if (!seats.has(action.seat)) {
					ctx.addIssue({
						code: "custom",
						message: "The action's seat is not in the hand",
						path: ["actions", index, "seat"],
					});
				} else if (action.action === "show" && !shownSeats.has(action.seat)) {
					ctx.addIssue({
						code: "custom",
						message: "A seat that shows must be marked as shown",
						path: ["actions", index, "seat"],
					});
				}
			}
		}),
]);

export type HandAddInput = z.infer<typeof handAddInputSchema>;
export type HandUpdateInput = z.infer<typeof handUpdateInputSchema>;
export type HandSetTagsInput = z.infer<typeof handSetTagsInputSchema>;
export type HandStakes = z.infer<typeof handStakesSchema>;

type HandRow = typeof hand.$inferSelect;
type HandSeatRow = typeof handSeat.$inferSelect;
type HandActionRow = typeof handAction.$inferSelect;

export interface HandTagOutput {
	id: string;
	name: string;
	reviewedAt: Date | null;
}

export type HandOutput = Omit<HandRow, "stakes" | "userId"> & {
	boards: string[];
	stakes: HandStakes | null;
	tags: HandTagOutput[];
};
export type HandSeatOutput = Omit<HandSeatRow, "handId" | "userId">;
export type HandActionOutput = Omit<HandActionRow, "handId" | "userId">;
export type HandDetailOutput = HandOutput & {
	actions: HandActionOutput[];
	seats: HandSeatOutput[];
};

interface OwnedHand {
	detail: HandRow["detail"];
	handNo: number;
	id: string;
	playSessionId: string;
	seq: number;
}

function toHandOutput(
	{ stakes, userId: _userId, ...row }: HandRow,
	boards: string[],
	tags: HandTagOutput[]
): HandOutput {
	return {
		...row,
		boards,
		stakes: stakes === null ? null : handStakesSchema.parse(JSON.parse(stakes)),
		tags,
	};
}

const OWNER_SCOPED_CHUNK_EXTRA = 1;

function groupByHand<Row extends { handId: string }, Value>(
	rows: Row[],
	value: (row: Row) => Value
): Map<string, Value[]> {
	const grouped = new Map<string, Value[]>();
	for (const row of rows) {
		const list = grouped.get(row.handId);
		if (list) {
			list.push(value(row));
		} else {
			grouped.set(row.handId, [value(row)]);
		}
	}
	return grouped;
}

async function loadBoards(
	db: Database,
	userId: string,
	handIds: string[]
): Promise<Map<string, string[]>> {
	const rows = await selectInChunks(
		handIds,
		(chunk) =>
			db
				.select({ cards: handBoard.cards, handId: handBoard.handId })
				.from(handBoard)
				.where(
					and(inArray(handBoard.handId, chunk), eq(handBoard.userId, userId))
				)
				.orderBy(asc(handBoard.handId), asc(handBoard.boardNo)),
		OWNER_SCOPED_CHUNK_EXTRA
	);
	return groupByHand(rows, ({ cards }) => cards);
}

async function loadTags(
	db: Database,
	userId: string,
	handIds: string[]
): Promise<Map<string, HandTagOutput[]>> {
	const rows = await selectInChunks(
		handIds,
		(chunk) =>
			db
				.select({
					handId: handTagLink.handId,
					id: handTag.id,
					name: handTag.name,
					reviewedAt: handTagLink.reviewedAt,
				})
				.from(handTagLink)
				.innerJoin(
					handTag,
					and(
						eq(handTag.id, handTagLink.tagId),
						eq(handTag.userId, handTagLink.userId)
					)
				)
				.where(
					and(
						eq(handTagLink.userId, userId),
						inArray(handTagLink.handId, chunk)
					)
				)
				.orderBy(asc(handTag.sortOrder), asc(handTag.id)),
		OWNER_SCOPED_CHUNK_EXTRA
	);
	return groupByHand(rows, ({ handId: _handId, ...tag }) => tag);
}

async function loadSeats(
	db: Database,
	userId: string,
	handIds: string[]
): Promise<Map<string, HandSeatOutput[]>> {
	const rows = await selectInChunks(
		handIds,
		(chunk) =>
			db
				.select()
				.from(handSeat)
				.where(
					and(inArray(handSeat.handId, chunk), eq(handSeat.userId, userId))
				)
				.orderBy(asc(handSeat.handId), asc(handSeat.seat)),
		OWNER_SCOPED_CHUNK_EXTRA
	);
	return groupByHand(
		rows,
		({ handId: _handId, userId: _userId, ...seat }) => seat
	);
}

async function loadActions(
	db: Database,
	userId: string,
	handIds: string[]
): Promise<Map<string, HandActionOutput[]>> {
	const rows = await selectInChunks(
		handIds,
		(chunk) =>
			db
				.select()
				.from(handAction)
				.where(
					and(inArray(handAction.handId, chunk), eq(handAction.userId, userId))
				)
				.orderBy(asc(handAction.handId), asc(handAction.seq)),
		OWNER_SCOPED_CHUNK_EXTRA
	);
	return groupByHand(
		rows,
		({ handId: _handId, userId: _userId, ...action }) => action
	);
}

export async function hydrateHandDetails(
	db: Database,
	userId: string,
	rows: HandRow[]
): Promise<HandDetailOutput[]> {
	const ids = rows.map(({ id }) => id);
	const [boards, tags, seats, actions] = await Promise.all([
		loadBoards(db, userId, ids),
		loadTags(db, userId, ids),
		loadSeats(db, userId, ids),
		loadActions(db, userId, ids),
	]);
	return rows.map((row) => ({
		...toHandOutput(row, boards.get(row.id) ?? [], tags.get(row.id) ?? []),
		actions: actions.get(row.id) ?? [],
		seats: seats.get(row.id) ?? [],
	}));
}

function forbidden(message: string): TRPCError {
	return new TRPCError({ code: "FORBIDDEN", message });
}

async function loadOwnedPlaySessionStatus(
	db: Database,
	userId: string,
	playSessionId: string
): Promise<(typeof playSession.$inferSelect)["status"]> {
	const [found] = await db
		.select({ status: playSession.status })
		.from(playSession)
		.where(
			and(eq(playSession.id, playSessionId), eq(playSession.userId, userId))
		);
	if (!found) {
		throw forbidden("You do not own this play session");
	}
	return found.status;
}

async function assertActivePlaySession(
	db: Database,
	userId: string,
	playSessionId: string
): Promise<void> {
	const status = await loadOwnedPlaySessionStatus(db, userId, playSessionId);
	if (status !== "active") {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Hands can be counted only while the play session is active",
		});
	}
}

async function assertOwnedReferences(
	db: Database,
	userId: string,
	references: { playerIds: string[]; variantId: string | null | undefined }
): Promise<{ selfPlayerId: string | null }> {
	if (references.variantId) {
		const [found] = await db
			.select({ id: gameVariant.id })
			.from(gameVariant)
			.where(
				and(
					eq(gameVariant.id, references.variantId),
					eq(gameVariant.userId, userId)
				)
			);
		if (!found) {
			throw forbidden("You do not own this game variant");
		}
	}
	const playerIds = [...new Set(references.playerIds)];
	if (playerIds.length === 0) {
		return { selfPlayerId: null };
	}
	const owned = await db
		.select({ id: player.id, isSelf: player.isSelf })
		.from(player)
		.where(and(inArray(player.id, playerIds), eq(player.userId, userId)));
	if (owned.length !== playerIds.length) {
		throw forbidden("You do not own this player");
	}
	return { selfPlayerId: owned.find(({ isSelf }) => isSelf)?.id ?? null };
}

async function loadOwnedHand(
	db: Database,
	userId: string,
	handId: string
): Promise<OwnedHand> {
	const [found] = await db
		.select({
			detail: hand.detail,
			handNo: hand.handNo,
			id: hand.id,
			playSessionId: hand.playSessionId,
			seq: hand.seq,
		})
		.from(hand)
		.where(and(eq(hand.id, handId), eq(hand.userId, userId)));
	if (!found) {
		throw forbidden("You do not own this hand");
	}
	return found;
}

function linkedHandConflict(error: unknown): unknown {
	if (isForeignKeyConstraintError(error)) {
		return new TRPCError({
			code: "CONFLICT",
			message: "This hand is linked to an all-in event",
		});
	}
	return error;
}

export function buildHandAddStatement(
	db: Database,
	userId: string,
	input: HandAddInput,
	now: Date
) {
	return db
		.insert(hand)
		.values({
			buttonSeat: input.buttonSeat ?? null,
			detail: "count",
			handNo: sql`(SELECT COALESCE(MAX(${hand.handNo}), 0) + 1 FROM ${hand} WHERE ${hand.playSessionId} = ${input.playSessionId})`,
			id: crypto.randomUUID(),
			levelOrdinal: input.levelOrdinal ?? null,
			playedAt:
				input.playedAt === undefined ? now : new Date(input.playedAt * 1000),
			playSessionId: input.playSessionId,
			seq: sql`(SELECT ${playSession.nextHandSeq} FROM ${playSession} WHERE ${playSession.id} = ${input.playSessionId})`,
			stakes: input.stakes ? JSON.stringify(input.stakes) : null,
			tableSize: input.tableSize ?? null,
			updatedAt: now,
			userId,
			variantId: input.variantId ?? null,
		})
		.returning();
}

function seatRows(
	userId: string,
	input: HandUpdateInput,
	selfPlayerId: string | null
) {
	if (input.detail === "count") {
		return [];
	}
	const seats = input.detail === "summary" ? [input.hero] : input.seats;
	return seats.map((seat) => ({
		handId: input.id,
		holeCards: seat.holeCards,
		isHero: seat.playerId !== null && seat.playerId === selfPlayerId,
		net: seat.net,
		playerId: seat.playerId,
		seat: seat.seat,
		showed: seat.showed,
		startStack: seat.startStack,
		userId,
	}));
}

function actionRows(userId: string, input: HandUpdateInput) {
	if (input.detail !== "full") {
		return [];
	}
	return input.actions.map((action, index) => ({
		action: action.action,
		allIn: action.allIn,
		amount: action.amount,
		handId: input.id,
		seat: action.seat,
		seq: index + 1,
		street: action.street,
		userId,
	}));
}

export interface HandTagChanges {
	tagIds: string[] | undefined;
	tagReviews: { reviewedAt: number | null; tagId: string }[];
}

export interface HandUpdatePlan {
	selfPlayerId: string | null;
	tags: HandTagChanges | undefined;
}

function tagLinkStatements(
	db: Database,
	userId: string,
	handId: string,
	tags: HandTagChanges | undefined
): BatchStatement[] {
	if (tags === undefined) {
		return [];
	}
	const owned = and(
		eq(handTagLink.handId, handId),
		eq(handTagLink.userId, userId)
	);
	const statements: BatchStatement[] = [];
	if (tags.tagIds !== undefined) {
		statements.push(
			db
				.delete(handTagLink)
				.where(
					and(
						owned,
						sql`${handTagLink.tagId} NOT IN (SELECT value FROM json_each(${JSON.stringify(tags.tagIds)}))`
					)
				),
			...insertChunks(
				tags.tagIds.map((tagId) => ({
					handId,
					reviewedAt: null,
					tagId,
					userId,
				})),
				(chunk) => db.insert(handTagLink).values(chunk).onConflictDoNothing()
			)
		);
	}
	if (tags.tagReviews.length > 0) {
		const reviews = JSON.stringify(
			tags.tagReviews.map(({ reviewedAt, tagId }) => [tagId, reviewedAt])
		);
		statements.push(
			...casUpdate(
				db,
				"hand-tag-review",
				db
					.update(handTagLink)
					.set({
						reviewedAt: sql`(SELECT json_extract(value, '$[1]') FROM json_each(${reviews}) WHERE json_extract(value, '$[0]') = ${handTagLink.tagId})`,
					})
					.where(
						and(
							owned,
							sql`${handTagLink.tagId} IN (SELECT json_extract(value, '$[0]') FROM json_each(${reviews}))`
						)
					),
				tags.tagReviews.length
			)
		);
	}
	return statements;
}

export function buildHandUpdateStatements(
	db: Database,
	userId: string,
	input: HandUpdateInput,
	plan: HandUpdatePlan,
	now: Date
): BatchStatement[] {
	const summary =
		input.detail === "count"
			? { memo: null, pot: null, rake: null }
			: { memo: input.memo, pot: input.pot, rake: input.rake };
	const boards =
		input.detail === "count"
			? []
			: input.boards.map((cards, index) => ({
					boardNo: index + 1,
					cards,
					handId: input.id,
					userId,
				}));
	const seats = seatRows(userId, input, plan.selfPlayerId);
	const actions = actionRows(userId, input);
	const statements: BatchStatement[] = [
		...casUpdate(
			db,
			"hand-update",
			db
				.update(hand)
				.set({
					buttonSeat: input.buttonSeat,
					detail: input.detail,
					levelOrdinal: input.levelOrdinal,
					stakes: input.stakes ? JSON.stringify(input.stakes) : null,
					tableSize: input.tableSize,
					variantId: input.variantId,
					...summary,
					updatedAt: now,
				})
				.where(and(eq(hand.id, input.id), eq(hand.userId, userId)))
		),
		db
			.delete(handAction)
			.where(
				and(eq(handAction.handId, input.id), eq(handAction.userId, userId))
			),
		db
			.delete(handSeat)
			.where(and(eq(handSeat.handId, input.id), eq(handSeat.userId, userId))),
		db
			.delete(handBoard)
			.where(and(eq(handBoard.handId, input.id), eq(handBoard.userId, userId))),
	];
	if (boards.length > 0) {
		statements.push(db.insert(handBoard).values(boards));
	}
	statements.push(
		...insertChunks(seats, (chunk) => db.insert(handSeat).values(chunk))
	);
	statements.push(
		...insertChunks(actions, (chunk) => db.insert(handAction).values(chunk))
	);
	statements.push(...tagLinkStatements(db, userId, input.id, plan.tags));
	return statements;
}

function buildHandDeleteStatements(
	db: Database,
	userId: string,
	target: Pick<OwnedHand, "id" | "playSessionId" | "seq">
): BatchStatement[] {
	const sameSession = and(
		eq(hand.playSessionId, target.playSessionId),
		eq(hand.userId, userId)
	);
	const shift = sql`(SELECT ${playSession.nextHandSeq} + 1 FROM ${playSession} WHERE ${playSession.id} = ${target.playSessionId})`;
	return [
		...casUpdate(
			db,
			"hand-delete",
			db
				.delete(hand)
				.where(and(eq(hand.id, target.id), eq(hand.userId, userId)))
		),
		db
			.update(hand)
			.set({ handNo: sql`${hand.handNo} + ${shift}` })
			.where(and(sameSession, gt(hand.seq, target.seq))),
		db
			.update(hand)
			.set({ handNo: sql`${hand.handNo} - ${shift} - 1` })
			.where(and(sameSession, gt(hand.seq, target.seq))),
	];
}

export async function addHand(
	db: Database,
	userId: string,
	input: HandAddInput,
	now: Date
): Promise<HandOutput> {
	await assertActivePlaySession(db, userId, input.playSessionId);
	await assertOwnedReferences(db, userId, {
		playerIds: [],
		variantId: input.variantId,
	});
	const [, , rows] = await guardedBatch(db, [
		guardStatement(
			db,
			"hand-add-active",
			sql`EXISTS (SELECT 1 FROM ${playSession} WHERE ${playSession.id} = ${input.playSessionId} AND ${playSession.userId} = ${userId} AND ${playSession.status} = 'active')`
		),
		db
			.update(playSession)
			.set({ nextHandSeq: sql`${playSession.nextHandSeq} + 1` })
			.where(
				and(
					eq(playSession.id, input.playSessionId),
					eq(playSession.userId, userId)
				)
			),
		buildHandAddStatement(db, userId, input, now),
	]);
	const [row] = rows;
	if (!row) {
		throw new Error("The hand insert returned no row");
	}
	return toHandOutput(row, [], []);
}

export async function undoLastHand(
	db: Database,
	userId: string,
	playSessionId: string
): Promise<void> {
	await assertActivePlaySession(db, userId, playSessionId);
	const [last] = await db
		.select({
			detail: hand.detail,
			handNo: hand.handNo,
			id: hand.id,
			playSessionId: hand.playSessionId,
			seq: hand.seq,
			tagged: sql<number>`EXISTS (SELECT 1 FROM ${handTagLink} WHERE ${handTagLink.handId} = ${hand.id} AND ${handTagLink.userId} = ${hand.userId})`,
		})
		.from(hand)
		.where(and(eq(hand.playSessionId, playSessionId), eq(hand.userId, userId)))
		.orderBy(desc(hand.seq))
		.limit(1);
	if (!last) {
		throw new TRPCError({
			code: "CONFLICT",
			message: "There is no hand to undo",
		});
	}
	if (last.detail !== "count" || last.tagged) {
		throw new TRPCError({
			code: "CONFLICT",
			message: "The last hand has details. Delete it from the hand list",
		});
	}
	try {
		await runGuardedBatch(
			db,
			casUpdate(
				db,
				"hand-undo",
				db
					.delete(hand)
					.where(
						and(
							eq(hand.id, last.id),
							eq(hand.userId, userId),
							eq(hand.detail, "count"),
							sql`NOT EXISTS (SELECT 1 FROM ${handTagLink} WHERE ${handTagLink.handId} = ${hand.id} AND ${handTagLink.userId} = ${userId})`,
							sql`${hand.seq} = (SELECT MAX(h.seq) FROM hand h WHERE h.play_session_id = ${playSessionId})`,
							sql`EXISTS (SELECT 1 FROM ${playSession} WHERE ${playSession.id} = ${playSessionId} AND ${playSession.userId} = ${userId} AND ${playSession.status} = 'active')`
						)
					)
			)
		);
	} catch (error) {
		throw linkedHandConflict(error);
	}
}

async function planTagChanges(
	db: Database,
	userId: string,
	input: HandSetTagsInput
): Promise<HandTagChanges | undefined> {
	if (input.tagIds === undefined && input.tagReviews === undefined) {
		return;
	}
	const tagReviews = input.tagReviews ?? [];
	await validateTagsOwnership(
		db,
		handTag,
		[...(input.tagIds ?? []), ...tagReviews.map(({ tagId }) => tagId)],
		userId
	);
	const attached =
		input.tagIds === undefined && tagReviews.length > 0
			? new Set(
					(
						await db
							.select({ tagId: handTagLink.tagId })
							.from(handTagLink)
							.where(
								and(
									eq(handTagLink.handId, input.id),
									eq(handTagLink.userId, userId)
								)
							)
					).map(({ tagId }) => tagId)
				)
			: new Set(input.tagIds);
	if (tagReviews.some(({ tagId }) => !attached.has(tagId))) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "A tag review must name a tag attached to the hand",
		});
	}
	return { tagIds: input.tagIds, tagReviews };
}

export async function updateHand(
	db: Database,
	userId: string,
	input: HandUpdateInput,
	now: Date
): Promise<HandDetailOutput> {
	await loadOwnedHand(db, userId, input.id);
	const { selfPlayerId } = await assertOwnedReferences(db, userId, {
		playerIds: seatRows(userId, input, null).flatMap(({ playerId }) =>
			playerId === null ? [] : [playerId]
		),
		variantId: input.variantId,
	});
	if (input.detail === "summary" && input.hero.playerId !== selfPlayerId) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message:
				"A summary hand's seat is Hero's, so it must name your own player",
		});
	}
	const tags = await planTagChanges(db, userId, input);
	await runGuardedBatch(
		db,
		buildHandUpdateStatements(db, userId, input, { selfPlayerId, tags }, now)
	);
	return await getHand(db, userId, input.id);
}

export async function setHandTags(
	db: Database,
	userId: string,
	input: HandSetTagsInput,
	now: Date
): Promise<HandDetailOutput> {
	await loadOwnedHand(db, userId, input.id);
	const tags = await planTagChanges(db, userId, input);
	await runGuardedBatch(db, [
		...casUpdate(
			db,
			"hand-set-tags",
			db
				.update(hand)
				.set({ updatedAt: now })
				.where(and(eq(hand.id, input.id), eq(hand.userId, userId)))
		),
		...tagLinkStatements(db, userId, input.id, tags),
	]);
	return await getHand(db, userId, input.id);
}

export async function deleteHand(
	db: Database,
	userId: string,
	handId: string
): Promise<void> {
	const target = await loadOwnedHand(db, userId, handId);
	try {
		await runGuardedBatch(db, buildHandDeleteStatements(db, userId, target));
	} catch (error) {
		throw linkedHandConflict(error);
	}
}

const handCursorSchema = z.object({
	id: z.string(),
	playSessionId: z.string(),
	seq: z.number().int().min(0),
});

export async function listHands(
	db: Database,
	userId: string,
	input: { cursor?: string; limit: number; playSessionId: string }
): Promise<{
	items: (HandOutput & { seats: HandSeatOutput[] })[];
	nextCursor: string | null;
}> {
	const cursor =
		input.cursor === undefined
			? undefined
			: decodeCursor(input.cursor, handCursorSchema);
	if (cursor && cursor.playSessionId !== input.playSessionId) {
		throw forbidden("This cursor belongs to another hand list");
	}
	await loadOwnedPlaySessionStatus(db, userId, input.playSessionId);
	const pageSize = input.limit;
	const conditions = [
		eq(hand.playSessionId, input.playSessionId),
		eq(hand.userId, userId),
	];
	if (cursor) {
		conditions.push(
			sql`(${hand.seq}, ${hand.id}) < (${cursor.seq}, ${cursor.id})`
		);
	}
	const rows = await db
		.select()
		.from(hand)
		.where(and(...conditions))
		.orderBy(desc(hand.seq), desc(hand.id))
		.limit(pageSize + 1);
	const page = rows.slice(0, pageSize);
	const boundary = rows.length > pageSize ? page.at(-1) : undefined;
	const pageIds = page.map(({ id }) => id);
	const [boards, tags, seats] = await Promise.all([
		loadBoards(db, userId, pageIds),
		loadTags(db, userId, pageIds),
		loadSeats(db, userId, pageIds),
	]);
	return {
		items: page.map((row) => ({
			...toHandOutput(row, boards.get(row.id) ?? [], tags.get(row.id) ?? []),
			seats: seats.get(row.id) ?? [],
		})),
		nextCursor: boundary
			? encodeCursor({
					id: boundary.id,
					playSessionId: input.playSessionId,
					seq: boundary.seq,
				})
			: null,
	};
}

export async function getHand(
	db: Database,
	userId: string,
	handId: string
): Promise<HandDetailOutput> {
	const [row] = await db
		.select()
		.from(hand)
		.where(and(eq(hand.id, handId), eq(hand.userId, userId)));
	if (!row) {
		throw forbidden("You do not own this hand");
	}
	const [detail] = await hydrateHandDetails(db, userId, [row]);
	if (!detail) {
		throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
	}
	return detail;
}
