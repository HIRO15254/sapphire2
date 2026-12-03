import type { TagColor } from "@sapphire2/db/constants/player-tag-colors";
import { idSchema } from "@sapphire2/db/schemas/id";
import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, getTableColumns, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import z from "zod";
import { protectedProcedure, router } from "../index";
import type { runBatch } from "../lib/batch";
import { isUniqueIndexConflictError } from "../lib/db-errors";
import { validateTagsOwnership } from "../lib/ownership";
import { guardStatement, runGuardedBatch } from "../lib/write-guard";

export const MAX_TAGS_PER_KIND = 500;

type TagTable = SQLiteTable & {
	createdAt: SQLiteColumn;
	id: SQLiteColumn;
	name: SQLiteColumn;
	sortOrder: SQLiteColumn;
	updatedAt: SQLiteColumn;
	userId: SQLiteColumn;
};

type TagLinkTable = SQLiteTable & {
	tagId: SQLiteColumn;
	userId: SQLiteColumn;
};

type Database = Parameters<typeof runBatch>[0];

export interface Tag {
	createdAt: Date;
	id: string;
	name: string;
	position: number;
	updatedAt: Date;
}

interface TagWriteInput {
	color?: TagColor;
	name?: string;
}

export const tagNameSchema = z.string().trim().min(1).max(50);

export const tagCreateInputSchema = z.strictObject({ name: tagNameSchema });

export const tagUpdateInputSchema = z.strictObject({
	id: idSchema,
	name: tagNameSchema,
});

export const tagIdInputSchema = z.strictObject({ id: idSchema });

export const tagReorderInputSchema = z.strictObject({
	ids: z
		.array(z.string().min(1))
		.max(MAX_TAGS_PER_KIND)
		.refine((ids) => new Set(ids).size === ids.length, {
			message: "ids must not repeat a tag",
		}),
});

export function tagSelection(table: TagTable) {
	return {
		createdAt: table.createdAt,
		id: table.id,
		name: table.name,
		position: table.sortOrder,
		updatedAt: table.updatedAt,
	};
}

function forbidden(): never {
	throw new TRPCError({
		code: "FORBIDDEN",
		message: "You do not own this tag",
	});
}

export function createTagRouter<
	TTag extends Tag,
	TCreate extends z.ZodType<{ name: string } & TagWriteInput>,
	TUpdate extends z.ZodType<{ id: string } & TagWriteInput>,
>(config: {
	createInputSchema: TCreate;
	extraColumns?: (keyof TagWriteInput)[];
	link: TagLinkTable;
	nameIndex: string;
	selection: Record<keyof TTag, SQLiteColumn>;
	table: TagTable;
	updateInputSchema: TUpdate;
}) {
	const { link, selection, table } = config;
	const columns = getTableColumns(table);
	const extraValues = (input: TagWriteInput) =>
		(config.extraColumns ?? []).flatMap((key) => {
			const value = input[key];
			return value === undefined ? [] : [[key, value] as const];
		});
	const handleConflict = (error: unknown): never => {
		if (isUniqueIndexConflictError(error, config.nameIndex)) {
			throw new TRPCError({
				cause: error,
				code: "CONFLICT",
				message: "A tag with this name already exists",
			});
		}
		throw error;
	};
	const listTags = async (db: Database, userId: string) =>
		(await db
			.select({ ...selection, usageCount: count(link.tagId) })
			.from(table)
			.leftJoin(
				link,
				and(eq(link.tagId, table.id), eq(link.userId, table.userId))
			)
			.where(eq(table.userId, userId))
			.groupBy(table.id)
			.orderBy(asc(table.sortOrder), asc(table.id))) as (TTag & {
			usageCount: number;
		})[];

	return router({
		create: protectedProcedure
			.input(config.createInputSchema)
			.mutation(async ({ ctx, input }) => {
				const id = crypto.randomUUID();
				const userId = ctx.session.user.id;
				const extras = extraValues(input);
				const insertColumns = [
					"id",
					"user_id",
					"name",
					"sort_order",
					"created_at",
					"updated_at",
					...extras.map(([key]) => columns[key]?.name ?? key),
				].map((name) => sql.identifier(name));
				const insertValues = [
					sql`${id}`,
					sql`${userId}`,
					sql`${input.name}`,
					sql`next_order`,
					sql`unixepoch()`,
					sql`unixepoch()`,
					...extras.map(([, value]) => sql`${value}`),
				];
				let inserted = 0;
				try {
					const result = await ctx.db.run(
						sql`INSERT INTO ${table} (${sql.join(insertColumns, sql`, `)})
						SELECT ${sql.join(insertValues, sql`, `)}
						FROM (SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order, count(*) AS total FROM ${table} WHERE user_id = ${userId})
						WHERE total < ${MAX_TAGS_PER_KIND}`
					);
					inserted = result.meta.changes;
				} catch (error) {
					handleConflict(error);
				}
				if (inserted === 0) {
					throw new TRPCError({
						code: "PRECONDITION_FAILED",
						message: `At most ${MAX_TAGS_PER_KIND} tags of one kind are allowed`,
					});
				}
				const [created] = await ctx.db
					.select(selection)
					.from(table)
					.where(and(eq(table.id, id), eq(table.userId, userId)));
				if (!created) {
					throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
				}
				return created as TTag;
			}),
		delete: protectedProcedure
			.input(tagIdInputSchema)
			.mutation(async ({ ctx, input }) => {
				const [deleted] = await ctx.db
					.delete(table)
					.where(
						and(eq(table.id, input.id), eq(table.userId, ctx.session.user.id))
					)
					.returning({ id: table.id });
				if (!deleted) {
					return forbidden();
				}
				return { success: true as const };
			}),
		list: protectedProcedure.query(({ ctx }) =>
			listTags(ctx.db, ctx.session.user.id)
		),
		reorder: protectedProcedure
			.input(tagReorderInputSchema)
			.mutation(async ({ ctx, input }) => {
				const userId = ctx.session.user.id;
				await validateTagsOwnership(ctx.db, table, input.ids, userId);
				const [owned] = await ctx.db
					.select({ total: count() })
					.from(table)
					.where(eq(table.userId, userId));
				if (owned?.total !== input.ids.length) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "ids must list every tag of this kind exactly once",
					});
				}
				await runGuardedBatch(ctx.db, [
					guardStatement(
						ctx.db,
						"tag_reorder_membership",
						sql`(SELECT count(*) FROM ${table} WHERE ${table.userId} = ${userId}) = ${input.ids.length}
							AND NOT EXISTS (
								SELECT 1 FROM ${table}
								WHERE ${table.userId} = ${userId}
								AND ${table.id} NOT IN (SELECT value FROM json_each(${JSON.stringify(input.ids)}))
							)`
					),
					...input.ids.map((id, position) =>
						ctx.db
							.update(table)
							.set({ sortOrder: position })
							.where(and(eq(table.id, id), eq(table.userId, userId)))
					),
				]);
				return listTags(ctx.db, userId);
			}),
		update: protectedProcedure
			.input(config.updateInputSchema)
			.mutation(async ({ ctx, input }) => {
				const values: Record<string, unknown> = Object.fromEntries(
					extraValues(input)
				);
				if (input.name !== undefined) {
					values.name = input.name;
				}
				try {
					const [updated] = (await ctx.db
						.update(table)
						.set(values)
						.where(
							and(eq(table.id, input.id), eq(table.userId, ctx.session.user.id))
						)
						.returning(selection)) as TTag[];
					if (!updated) {
						return forbidden();
					}
					return updated;
				} catch (error) {
					return handleConflict(error);
				}
			}),
	});
}
