import { PLAY_EVENT_PAYLOADS } from "@sapphire2/db/constants/play-event-payloads";
import { payloadSchemaForScreenKey } from "@sapphire2/db/schemas/filter-preset";
import { describe, expect } from "vitest";
import z from "zod";
import { type ApiFixture, requireCreatedRow, test } from "./test-fixture";

const ID_KEY = /Ids?$/u;

function idPaths(schema: z.ZodType, prefix = ""): string[] {
	if (schema instanceof z.ZodObject) {
		return Object.entries(schema.shape).flatMap(([key, value]) =>
			ID_KEY.test(key)
				? [`${prefix}${key}`]
				: idPaths(value as z.ZodType, `${prefix}${key}.`)
		);
	}
	if (schema instanceof z.ZodArray) {
		return idPaths(schema.element as z.ZodType, `${prefix.slice(0, -1)}[].`);
	}
	if (
		schema instanceof z.ZodOptional ||
		schema instanceof z.ZodNullable ||
		schema instanceof z.ZodDefault
	) {
		return idPaths(schema.unwrap() as z.ZodType, prefix);
	}
	if (schema instanceof z.ZodUnion) {
		return schema.options.flatMap((option) =>
			idPaths(option as z.ZodType, prefix)
		);
	}
	return [];
}

function sortedPaths(schemas: z.ZodType[]): string[] {
	return [...new Set(schemas.flatMap((schema) => idPaths(schema)))].sort();
}

async function currency(api: ApiFixture, name: string) {
	return requireCreatedRow(
		await api.alice.asset.create({ kind: "currency", name })
	);
}

type StaleReference = (api: ApiFixture) => Promise<{
	payload: Record<string, unknown>;
	remove: () => Promise<unknown>;
}>;

const FILTER_PRESET_REFERENCES: Record<string, StaleReference> = {
	assetId: async (api) => {
		const chips = await currency(api, "Chips");
		return {
			payload: { assetId: chips.id },
			remove: () => api.alice.asset.delete({ id: chips.id }),
		};
	},
	baseAssetId: async (api) => {
		const jpy = await currency(api, "JPY");
		await api.alice.userSetting.update({ baseAssetId: jpy.id });
		const usd = await currency(api, "USD");
		return {
			payload: { baseAssetId: usd.id, valuation: "real" },
			remove: () => api.alice.asset.delete({ id: usd.id }),
		};
	},
	entryTagIds: async (api) => {
		const tag = requireCreatedRow(
			await api.alice.entryTag.create({ name: "Deep" })
		);
		return {
			payload: { entryTagIds: [tag.id], normalized: true },
			remove: () => api.alice.entryTag.delete({ id: tag.id }),
		};
	},
	roomId: async (api) => {
		const room = requireCreatedRow(
			await api.alice.room.create({ name: "Club" })
		);
		return {
			payload: { normalized: true, roomId: room.id },
			remove: () => api.alice.room.delete({ id: room.id }),
		};
	},
	tournamentTagIds: async (api) => {
		const tag = requireCreatedRow(
			await api.alice.tournamentTag.create({ name: "Deep" })
		);
		return {
			payload: { normalized: true, tournamentTagIds: [tag.id] },
			remove: () => api.alice.tournamentTag.delete({ id: tag.id }),
		};
	},
};

type EventReference =
	| { column: string; kind: "foreign key"; references: string; table: string }
	| { kind: "delete guard"; rejectsDelete: (api: ApiFixture) => Promise<void> };

const PLAY_EVENT_REFERENCES: Record<string, EventReference> = {
	assetId: {
		column: "asset_id",
		kind: "foreign key",
		references: "asset",
		table: "ledger_line",
	},
	handId: {
		column: "hand_id",
		kind: "foreign key",
		references: "hand",
		table: "play_event",
	},
	"payments[].assetId": {
		column: "asset_id",
		kind: "foreign key",
		references: "asset",
		table: "ledger_line",
	},
	"payments[].priceId": {
		column: "price_id",
		kind: "foreign key",
		references: "tournament_rule_price",
		table: "ledger_line",
	},
	playerId: {
		kind: "delete guard",
		rejectsDelete: async (api) => {
			const started = await api.alice.live.create({
				kind: "tournament",
				payments: [],
			});
			const villain = requireCreatedRow(
				await api.alice.player.create({ name: "Villain" })
			);
			await api.alice.tablePlayer.add({
				entryId: started.id,
				playerId: villain.id,
				seatPosition: 1,
			});
			await expect(
				api.alice.player.delete({ id: villain.id })
			).rejects.toMatchObject({ code: "CONFLICT" });
		},
	},
	priceId: {
		kind: "delete guard",
		rejectsDelete: async (api) => {
			const jpy = await currency(api, "JPY");
			const room = requireCreatedRow(
				await api.alice.room.create({ name: "Club" })
			);
			const master = await api.alice.tournament.create({
				name: "Daily",
				roomId: room.id,
				rule: {
					prices: [
						{
							amount: 5000,
							assetId: jpy.id,
							chips: 30_000,
							fee: 0,
							kind: "addon",
						},
					],
				},
			});
			const priceId = master.ruleVersion.prices[0]?.id ?? "";
			const started = await api.alice.live.create({
				kind: "tournament",
				payments: [],
				tournamentId: master.id,
			});
			await api.alice.playEvent.create({
				entryId: started.id,
				eventType: "purchase_chips",
				payload: { payments: [], priceId },
			});
			await api.alice.live.relink({
				id: started.id,
				keepRule: true,
				tournamentId: null,
			});
			await expect(
				api.alice.tournament.delete({ id: master.id })
			).rejects.toMatchObject({ code: "CONFLICT" });
		},
	},
};

describe("ids stored in JSON payloads", () => {
	test("every id field of a stored payload is registered with its protection", () => {
		expect(
			sortedPaths([
				payloadSchemaForScreenKey("sessions"),
				payloadSchemaForScreenKey("statistics"),
			])
		).toEqual(Object.keys(FILTER_PRESET_REFERENCES).sort());
		expect(
			sortedPaths(
				Object.values(PLAY_EVENT_PAYLOADS).flatMap((schemas) =>
					Object.values(schemas)
				)
			)
		).toEqual(Object.keys(PLAY_EVENT_REFERENCES).sort());
	});

	for (const [field, stale] of Object.entries(FILTER_PRESET_REFERENCES)) {
		test(`a saved preset drops ${field} once its target is gone and still runs`, async ({
			api,
		}) => {
			const { payload, remove } = await stale(api);
			await api.alice.filterPreset.create({
				name: "Saved",
				payload,
				screenKey: "statistics",
			});
			await remove();
			const [listed] = await api.alice.filterPreset.list({
				screenKey: "statistics",
			});
			expect(listed?.payload).not.toHaveProperty(field);
			await expect(
				api.alice.stats.summary(listed?.payload ?? {})
			).resolves.toBeDefined();
		});
	}

	for (const [field, reference] of Object.entries(PLAY_EVENT_REFERENCES)) {
		if (reference.kind === "foreign key") {
			test(`event ${field} is held by the ${reference.table}.${reference.column} foreign key`, async ({
				api,
			}) => {
				const keys = await api.d1
					.prepare(`PRAGMA foreign_key_list(${reference.table})`)
					.all<{ from: string; table: string }>();
				expect(keys.results).toContainEqual(
					expect.objectContaining({
						from: reference.column,
						table: reference.references,
					})
				);
			});
		} else {
			test(`event ${field} keeps its target from being deleted`, async ({
				api,
			}) => {
				await reference.rejectsDelete(api);
			});
		}
	}
});
