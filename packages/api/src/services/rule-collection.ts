import type { Database } from "@sapphire2/db";
import { gameLineup } from "@sapphire2/db/schema/game-lineup";
import { cashRule, tournamentRule } from "@sapphire2/db/schema/rule";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { runGuardedBatch } from "../lib/write-guard";

export function cashRuleRootIds(userId: string): SQL {
	return sql`SELECT rg.current_rule_id FROM ring_game rg WHERE rg.user_id = ${userId}
UNION SELECT ec.cash_rule_id FROM entry e JOIN entry_cash ec ON ec.entry_id = e.id WHERE e.user_id = ${userId}`;
}

export function tournamentRuleRootIds(userId: string): SQL {
	return sql`SELECT t.current_rule_id FROM tournament t WHERE t.user_id = ${userId}
UNION SELECT et.tournament_rule_id FROM entry e JOIN entry_tournament et ON et.entry_id = e.id WHERE e.user_id = ${userId}
UNION SELECT p.rule_id FROM ledger_line ll JOIN tournament_rule_price p ON p.id = ll.price_id AND p.user_id = ll.user_id WHERE ll.user_id = ${userId} AND ll.price_id IS NOT NULL
UNION SELECT p.rule_id FROM play_event pe JOIN tournament_rule_price p ON p.id = json_extract(pe.payload, '$.priceId') AND p.user_id = pe.user_id WHERE pe.user_id = ${userId}`;
}

export function liveCashRuleIds(userId: string): SQL {
	return sql`WITH RECURSIVE live_cash_rule(id) AS (
${cashRuleRootIds(userId)}
UNION SELECT cr.parent_rule_id FROM cash_rule cr JOIN live_cash_rule live ON cr.id = live.id WHERE cr.parent_rule_id IS NOT NULL
) SELECT id FROM live_cash_rule`;
}

export function liveTournamentRuleIds(userId: string): SQL {
	return sql`WITH RECURSIVE live_tournament_rule(id) AS (
${tournamentRuleRootIds(userId)}
UNION SELECT tr.parent_rule_id FROM tournament_rule tr JOIN live_tournament_rule live ON tr.id = live.id WHERE tr.parent_rule_id IS NOT NULL
) SELECT id FROM live_tournament_rule`;
}

export async function collectUnreachableRules(
	db: Database,
	userId: string
): Promise<void> {
	await runGuardedBatch(db, [
		db
			.delete(cashRule)
			.where(
				and(
					eq(cashRule.userId, userId),
					sql`${cashRule.id} NOT IN (${liveCashRuleIds(userId)})`
				)
			),
		db
			.delete(tournamentRule)
			.where(
				and(
					eq(tournamentRule.userId, userId),
					sql`${tournamentRule.id} NOT IN (${liveTournamentRuleIds(userId)})`
				)
			),
		db
			.delete(gameLineup)
			.where(
				and(
					eq(gameLineup.userId, userId),
					sql`NOT EXISTS (SELECT 1 FROM cash_rule r WHERE r.lineup_id = ${gameLineup.id} AND r.user_id = ${gameLineup.userId})`,
					sql`NOT EXISTS (SELECT 1 FROM tournament_rule r WHERE r.lineup_id = ${gameLineup.id} AND r.user_id = ${gameLineup.userId})`,
					sql`NOT EXISTS (SELECT 1 FROM tournament_rule_level l WHERE l.lineup_id = ${gameLineup.id} AND l.user_id = ${gameLineup.userId})`
				)
			),
	]);
}
