import { idSchema } from "@sapphire2/db/schemas/id";
import z from "zod";
import { protectedProcedure, router } from "../index";
import { instantSchema } from "../lib/instant";
import {
	createPlayEvent,
	deletePlayEvent,
	listPlayEvents,
	PLAY_EVENT_INPUT_PAYLOADS,
	type PlayEventInputType,
	updatePlayEvent,
} from "../services/play-event";

const createFields = {
	entryId: idSchema,
	occurredAt: instantSchema.optional(),
	playSessionId: idSchema.optional(),
};

function createVariant<Type extends PlayEventInputType>(eventType: Type) {
	return z.strictObject({
		...createFields,
		eventType: z.literal(eventType),
		payload: PLAY_EVENT_INPUT_PAYLOADS[eventType],
	});
}

export const playEventCreateInputSchema = z.discriminatedUnion("eventType", [
	createVariant("table_change"),
	createVariant("session_pause"),
	createVariant("session_resume"),
	createVariant("chips_add_remove"),
	createVariant("all_in"),
	createVariant("purchase_chips"),
	createVariant("reentry"),
	createVariant("update_stack"),
	createVariant("memo"),
]);

export const playEventRouter = router({
	create: protectedProcedure
		.input(playEventCreateInputSchema)
		.mutation(
			async ({ ctx, input }) =>
				await createPlayEvent(ctx.db, ctx.session.user.id, input, new Date())
		),

	delete: protectedProcedure
		.input(z.strictObject({ id: idSchema }))
		.mutation(async ({ ctx, input }) => {
			await deletePlayEvent(ctx.db, ctx.session.user.id, input.id, new Date());
			return { success: true as const };
		}),
	list: protectedProcedure
		.input(
			z.strictObject({ entryId: idSchema, playSessionId: idSchema.optional() })
		)
		.query(
			async ({ ctx, input }) =>
				await listPlayEvents(ctx.db, ctx.session.user.id, input)
		),

	update: protectedProcedure
		.input(
			z.strictObject({
				id: idSchema,
				occurredAt: instantSchema.optional(),
				payload: z.record(z.string(), z.unknown()).optional(),
			})
		)
		.mutation(
			async ({ ctx, input }) =>
				await updatePlayEvent(ctx.db, ctx.session.user.id, input, new Date())
		),
});
