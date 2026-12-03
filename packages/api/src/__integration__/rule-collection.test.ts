import { describe, expect } from "vitest";
import { type ApiFixture, requireCreatedRow, test } from "./test-fixture";

async function customGame(api: ApiFixture) {
	await api.alice.gameVariant.list();
	const group = requireCreatedRow(
		await api.alice.gameGroup.create({
			blind1Label: "SB",
			blind2Label: "BB",
			blind3Label: "Straddle",
			label: "Custom",
		})
	);
	const variant = requireCreatedRow(
		await api.alice.gameVariant.create({ groupId: group.id, label: "Game A" })
	);
	const partner = requireCreatedRow(
		await api.alice.gameVariant.create({ groupId: group.id, label: "Game B" })
	);
	const room = requireCreatedRow(await api.alice.room.create({ name: "Club" }));
	return { group, partner, room, variant };
}

async function unreachableRows(api: ApiFixture) {
	const row = await api.d1
		.prepare(
			`SELECT
(SELECT count(*) FROM cash_rule WHERE id NOT IN (SELECT current_rule_id FROM ring_game UNION SELECT cash_rule_id FROM entry_cash UNION SELECT parent_rule_id FROM cash_rule WHERE parent_rule_id IS NOT NULL)) AS cash,
(SELECT count(*) FROM tournament_rule WHERE id NOT IN (SELECT current_rule_id FROM tournament UNION SELECT tournament_rule_id FROM entry_tournament UNION SELECT parent_rule_id FROM tournament_rule WHERE parent_rule_id IS NOT NULL UNION SELECT p.rule_id FROM tournament_rule_price p JOIN ledger_line l ON l.price_id = p.id)) AS tournament,
(SELECT count(*) FROM game_lineup g WHERE NOT EXISTS (SELECT 1 FROM cash_rule r WHERE r.lineup_id = g.id) AND NOT EXISTS (SELECT 1 FROM tournament_rule r WHERE r.lineup_id = g.id) AND NOT EXISTS (SELECT 1 FROM tournament_rule_level l WHERE l.lineup_id = g.id)) AS lineup`
		)
		.first<{ cash: number; lineup: number; tournament: number }>();
	return row;
}

describe("rule versions and lineups nothing reaches", () => {
	test("game masters used only by deleted ring games and tournaments can be deleted", async ({
		api,
	}) => {
		const { group, partner, room, variant } = await customGame(api);
		const mix = requireCreatedRow(
			await api.alice.gameMix.create({
				games: [variant.id, partner.id],
				label: "Mix",
			})
		);
		const ring = await api.alice.ringGame.create({
			name: "Mixed",
			roomId: room.id,
			rule: {
				game: { gameMixId: mix.id },
				stakes: [{ blind1: 1, blind2: 2, gameGroupId: group.id }],
			},
		});
		const mtt = await api.alice.tournament.createWithLevels({
			name: "Custom MTT",
			roomId: room.id,
			rule: {
				game: { variantId: variant.id },
				levels: [
					{
						isBreak: false,
						minutes: 20,
						stakes: [{ blind1: 1, blind2: 2, gameGroupId: group.id }],
					},
				],
			},
		});
		await api.alice.ringGame.delete({ id: ring.id });
		await api.alice.tournament.delete({ id: mtt.id });

		await api.alice.gameMix.delete({ id: mix.id });
		await api.alice.gameVariant.delete({ id: variant.id });
		await api.alice.gameVariant.delete({ id: partner.id });
		await api.alice.gameGroup.delete({ id: group.id });
		expect(await unreachableRows(api)).toEqual({
			cash: 0,
			lineup: 0,
			tournament: 0,
		});
	});

	test("deleting an unlinked entry releases the blind value and game its rule held", async ({
		api,
	}) => {
		const { group, variant } = await customGame(api);
		const recorded = await api.alice.entry.create({
			kind: "cash",
			playedOn: "2026-09-01",
			rule: {
				game: { variantId: variant.id },
				stakes: [{ blind1: 1, blind2: 2, blind3: 4, gameGroupId: group.id }],
			},
		});
		await expect(
			api.alice.gameGroup.update({ blind3Label: null, id: group.id })
		).rejects.toMatchObject({ code: "CONFLICT" });

		await api.alice.entry.delete({ id: recorded.id });
		await api.alice.gameGroup.update({ blind3Label: null, id: group.id });
		await api.alice.gameVariant.delete({ id: variant.id });
		expect(await unreachableRows(api)).toEqual({
			cash: 0,
			lineup: 0,
			tournament: 0,
		});
	});

	test("a blind label stays locked while an entry keeps the value, and frees once nothing uses it", async ({
		api,
	}) => {
		const { group, room, variant } = await customGame(api);
		const game = { variantId: variant.id };
		const ring = await api.alice.ringGame.create({
			name: "Straddle game",
			roomId: room.id,
			rule: {
				game,
				stakes: [{ blind1: 1, blind2: 2, blind3: 4, gameGroupId: group.id }],
			},
		});
		const recorded = await api.alice.entry.create({
			kind: "cash",
			playedOn: "2026-09-01",
			ringGameId: ring.id,
		});
		await api.alice.ringGame.update({
			id: ring.id,
			rule: {
				game,
				stakes: [{ blind1: 1, blind2: 2, blind3: null, gameGroupId: group.id }],
			},
		});
		await expect(
			api.alice.gameGroup.update({ blind3Label: null, id: group.id })
		).rejects.toMatchObject({ code: "CONFLICT" });

		await api.alice.entry.applyMasterRule({ id: recorded.id });
		await api.alice.gameGroup.update({ blind3Label: null, id: group.id });
	});

	test("an undone price edit no longer holds its asset", async ({ api }) => {
		const { room } = await customGame(api);
		const usd = requireCreatedRow(
			await api.alice.asset.create({ kind: "currency", name: "USD" })
		);
		const mtt = await api.alice.tournament.create({
			name: "Daily",
			roomId: room.id,
			rule: {},
		});
		await api.alice.tournament.update({
			id: mtt.id,
			rule: {
				prices: [
					{
						amount: 100,
						assetId: usd.id,
						chips: 10_000,
						fee: 0,
						kind: "entry",
					},
				],
			},
		});
		const listed = async () =>
			(await api.alice.asset.list()).find((row) => row.id === usd.id)
				?.isReferenced;
		expect(await listed()).toBe(true);

		await api.alice.tournament.restoreRule({
			id: mtt.id,
			ruleVersionId: mtt.currentRuleId,
		});
		expect(await listed()).toBe(false);
		await api.alice.asset.delete({ id: usd.id });
	});

	test("a price an entry line still uses keeps its version, readable as a line price", async ({
		api,
	}) => {
		const { room } = await customGame(api);
		const jpy = requireCreatedRow(
			await api.alice.asset.create({ kind: "currency", name: "JPY" })
		);
		const mtt = await api.alice.tournament.create({
			name: "Daily",
			roomId: room.id,
			rule: {
				prices: [
					{
						amount: 100,
						assetId: jpy.id,
						chips: 10_000,
						fee: 0,
						kind: "entry",
					},
				],
			},
		});
		const [oldPrice] = mtt.ruleVersion.prices;
		const recorded = await api.alice.entry.create({
			kind: "tournament",
			payments: [
				{
					assetId: jpy.id,
					effect: "real",
					priceId: oldPrice?.id,
					quantity: 100,
					role: "buy_in",
				},
			],
			playedOn: "2026-09-01",
			tournamentId: mtt.id,
		});
		await api.alice.tournament.update({
			id: mtt.id,
			rule: {
				prices: [
					{
						amount: 200,
						assetId: jpy.id,
						chips: 20_000,
						fee: 0,
						kind: "entry",
					},
				],
			},
		});
		await api.alice.entry.applyMasterRule({ id: recorded.id });
		const unused = requireCreatedRow(
			await api.alice.asset.create({ kind: "currency", name: "Unused" })
		);
		await api.alice.asset.delete({ id: unused.id });

		const applied = await api.alice.entry.getById({ id: recorded.id });
		expect(applied.kind === "tournament" && applied.linePrices).toEqual([
			oldPrice,
		]);
	});

	test("undoing an anonymous seat removes the temporary player it created", async ({
		api,
	}) => {
		const started = await api.alice.live.create({
			kind: "tournament",
			payments: [],
		});
		const seated = await api.alice.tablePlayer.addTemporary({
			entryId: started.id,
			seatPosition: 2,
		});
		await api.alice.playEvent.delete({ id: seated.eventId });
		const players = await api.d1
			.prepare("SELECT id FROM player WHERE id = ?")
			.bind(seated.playerId)
			.all();
		expect(players.results).toEqual([]);
	});
});
