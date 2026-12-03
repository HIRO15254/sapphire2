import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { appRouter } from "../routers";

const RACE_TESTED: Record<string, string> = {
	"assetRate.create": "asset.test.ts",
	"entry.create": "entry.test.ts",
	"entry.overrideRule": "entry-rule-operations.test.ts",
	"entry.pushRuleToMaster": "entry-rule-operations.test.ts",
	"entry.update": "entry.test.ts",
	"entryTag.reorder": "tag-router.test.ts",
	"filterPreset.clearDefault": "filter-preset.test.ts",
	"filterPreset.setDefault": "filter-preset.test.ts",
	"gameGroup.update": "game-masters.test.ts",
	"gameMix.create": "game-masters.test.ts",
	"gameMix.update": "game-masters.test.ts",
	"hand.add": "hand.test.ts",
	"hand.delete": "hand.test.ts",
	"hand.setTags": "hand.test.ts",
	"hand.undoLast": "hand.test.ts",
	"hand.update": "hand.test.ts",
	"handTag.reorder": "tag-router.test.ts",
	"ledger.createAdjustment": "ledger.test.ts",
	"ledger.update": "ledger.test.ts",
	"live.create": "live.test.ts",
	"live.discard": "live.test.ts",
	"live.overrideRule": "entry-rule-operations.test.ts",
	"live.startNextPlay": "live.test.ts",
	"live.undoStartNextPlay": "live.test.ts",
	"playEvent.create": "live.test.ts",
	"player.delete": "live.test.ts",
	"playerTag.reorder": "tag-router.test.ts",
	"ringGame.create": "game-masters.test.ts",
	"ringGame.update": "ring-game-rules.test.ts",
	"room.archive": "room.test.ts",
	"room.restore": "room.test.ts",
	"room.toggleFavorite": "room.test.ts",
	"room.update": "room.test.ts",
	"tablePlayer.add": "entry-rule-operations.test.ts",
	"tournament.update": "tournament-rule.test.ts",
	"tournamentTag.reorder": "tag-router.test.ts",
	"userSetting.update": "asset.test.ts",
};

const RACE_EXEMPT: Record<string, string> = {
	"aiExtract.extractTablePlayers":
		"writes no row: it returns what the model read from an image",
	"aiExtract.extractTournamentData":
		"writes no row: it returns what the model read from an image",
	"aiExtract.suggestIconKeywords":
		"writes no row: it returns model suggestions",
	"location.resolveLink":
		"writes no row: it resolves a map link through an external service",
	"location.search": "writes no row: it searches an external place service",
	"mcpConnection.revoke":
		"reads nothing first: one batch deletes the client's tokens by owner and client id",
	"updateNoteView.markViewed":
		"reads nothing first: an insert that ignores an existing view of the same version",
};

const RACE_UNTESTED: readonly string[] = [
	"asset.archive",
	"asset.create",
	"asset.delete",
	"asset.restore",
	"asset.toggleFavorite",
	"asset.update",
	"assetRate.delete",
	"entry.applyMasterRule",
	"entry.delete",
	"entry.relink",
	"entry.restoreRule",
	"entryTag.create",
	"entryTag.delete",
	"entryTag.update",
	"filterPreset.create",
	"filterPreset.delete",
	"filterPreset.update",
	"gameGroup.archive",
	"gameGroup.create",
	"gameGroup.delete",
	"gameGroup.restore",
	"gameMix.archive",
	"gameMix.delete",
	"gameMix.restore",
	"gameVariant.archive",
	"gameVariant.create",
	"gameVariant.delete",
	"gameVariant.restore",
	"gameVariant.update",
	"handTag.create",
	"handTag.delete",
	"handTag.update",
	"ledger.createExchange",
	"ledger.delete",
	"ledgerCategory.archive",
	"ledgerCategory.create",
	"ledgerCategory.delete",
	"ledgerCategory.restore",
	"ledgerCategory.update",
	"live.applyMasterRule",
	"live.complete",
	"live.createAndAssignRingGame",
	"live.createAndAssignTournament",
	"live.endPlay",
	"live.pushRuleToMaster",
	"live.relink",
	"live.restoreRule",
	"live.undoEndPlay",
	"live.update",
	"playEvent.delete",
	"playEvent.update",
	"player.create",
	"player.update",
	"playerTag.create",
	"playerTag.delete",
	"playerTag.update",
	"ringGame.archive",
	"ringGame.delete",
	"ringGame.restore",
	"ringGame.restoreRule",
	"room.create",
	"room.delete",
	"tablePlayer.addNew",
	"tablePlayer.addTemporary",
	"tablePlayer.remove",
	"tablePlayer.updateSeat",
	"tournament.archive",
	"tournament.create",
	"tournament.createWithLevels",
	"tournament.delete",
	"tournament.restore",
	"tournament.restoreRule",
	"tournament.updateWithLevels",
	"tournamentTag.create",
	"tournamentTag.delete",
	"tournamentTag.update",
];

const mutations = Object.entries(
	appRouter._def.procedures as unknown as Record<
		string,
		{ _def: { type: string } }
	>
)
	.filter(([, procedure]) => procedure._def.type === "mutation")
	.map(([path]) => path)
	.sort();

const RACING_CALL = /raceCaller\(|new Proxy\(api\.db/u;

function integrationSource(file: string): string {
	return readFileSync(
		new URL(`../__integration__/${file}`, import.meta.url),
		"utf8"
	);
}

describe("race coverage of appRouter mutations (untested ones tracked in SA2-741)", () => {
	test("every mutation is race-tested, exempt with a reason, or listed as untested, exactly once", () => {
		const classified = [
			...Object.keys(RACE_TESTED),
			...Object.keys(RACE_EXEMPT),
			...RACE_UNTESTED,
		].sort();
		expect(classified).toEqual(mutations);
	});

	test("a race-tested mutation names an integration file that races it", () => {
		for (const [path, file] of Object.entries(RACE_TESTED)) {
			const source = integrationSource(file);
			const procedure = path.split(".").at(-1) ?? path;
			expect(
				RACING_CALL.test(source) && source.includes(procedure),
				`${path} in ${file}`
			).toBe(true);
		}
	});
});
