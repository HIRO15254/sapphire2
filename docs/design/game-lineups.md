# Game Lineups and Rule Versions

Historical context is preserved in the [archive](../archive/game-lineups-history.md).

This document describes lineups and immutable rule versions. [`data-model.md`](data-model.md) owns the shared invariants; [`api.md`](api.md) owns procedure schemas and the MCP map.

## Purpose and structure

A **lineup** answers which games are played, grouped by blind structure. A **rule version** adds stakes, scalar rules and, for a tournament, levels and prices. An entry shares its master's immutable version until it overrides it. Editing a master advances its current version without changing any historical entry.

```text
game_mix ── game_lineup ── game_lineup_group ── game_lineup_variant ── game_variant
                              │ game_group_id (structure frozen when written)
ring_game ── current_rule_id → cash_rule ── cash_rule_stake
                                  ↑ entry_cash.cash_rule_id
tournament ─ current_rule_id → tournament_rule ── tournament_rule_price
                                  │                     ↑ ledger_line.price_id
                                  └─ tournament_rule_level ── tournament_rule_level_stake
                                  ↑ entry_tournament.tournament_rule_id
```

Names resolve through ids, including archived rows. A rename changes the displayed name, not the historical composition or the statistics bucket. Moving a variant to another game group does not change the structure stored on existing lineup groups.

## Tables and database constraints

Unless stated otherwise, every row carries `user_id NOT NULL`; id-bearing rows use `id TEXT PRIMARY KEY`, `created_at`, and `UNIQUE (id, user_id)`. References to owned entities include `user_id`. User deletion cascades; children of an aggregate cascade from their parent. References across aggregates use NO ACTION, never RESTRICT or SET NULL. Declare each parent's referenced UNIQUE key before creating its children. Register the tables in `packages/db/src/schema.ts` and keep the Drizzle schema and migration metadata aligned.

### Lineups

| Table | Columns and keys | References |
| --- | --- | --- |
| `game_lineup` | `id`, `user_id`, nullable `game_mix_id`, `created_at` | `(game_mix_id, user_id) → game_mix(id, user_id)` NO ACTION |
| `game_lineup_group` | `id`, `user_id`, `lineup_id`, `position`, `game_group_id`, nullable `name`; UNIQUE `(lineup_id, position)`, `(lineup_id, id)`, `(id, user_id)` | `(lineup_id, user_id) → game_lineup` CASCADE; `(game_group_id, user_id) → game_group` NO ACTION |
| `game_lineup_variant` | `user_id`, `lineup_id`, `lineup_group_id`, `variant_id`, `position`; PK `(lineup_group_id, variant_id)`, UNIQUE `(lineup_group_id, position)`, `(lineup_id, variant_id)` | `(lineup_group_id, user_id) → game_lineup_group` CASCADE; `(lineup_id, lineup_group_id) → game_lineup_group(lineup_id, id)` CASCADE; `(variant_id, user_id) → game_variant` NO ACTION |

Positions are nonnegative integers. `lineup_id` on the variant junction makes “a variant occurs at most once in a lineup” an enforceable UNIQUE constraint, not a cross-group API convention. `game_group(id, user_id)` must have a UNIQUE key before these references exist.

A lineup has at least one group and each group at least one variant (API validation and [structural audit A-14](data-audits.md)). A newly assembled group contains variants whose current group matches `game_group_id`; existing compositions are not revalidated against later variant moves.

Built-in structures define these blind fields and required flags (`blind1Required`, `blind2Required`, `blind3Required`):

| Structure | blind1 | blind2 | blind3 |
| --- | --- | --- | --- |
| Limit | Small Bet — Must | Big Bet — Must | No label — Optional |
| Stud | Small Bet — Must | Big Bet — Must | Bring-in — Optional |
| Big Bet | SB — Must | BB — Must | No label — Optional |

Big Bet has only SB and BB; there is no Straddle field. User-created structures default all three flags to false (Optional). Ante is outside this requirement.

Only a labeled field may be Required (BAD_REQUEST otherwise). Rule writes reject a NULL required blind or a value in an unlabeled field using the lineup group’s stored `game_group_id`. New stake writes guard the validated group labels and required flags in the same batch; a concurrent change returns CONFLICT. Reusing an existing version does not revalidate its stakes. Clearing a label returns CONFLICT while a stake with a value in that field belongs to a **root** version (see [Archive and deletion](#archive-and-deletion)); stakes of versions kept only as a parent or for Undo do not count.

### Fixed ante type

`game_group.fixed_ante_type` is NULL (each stake chooses its ante type) or `none | all | bb`, which fixes the type of every stake the client supplies for that structure. It is a per-structure setting, never a special case of a built-in key, so a user-created structure can carry the same condition; built-in Stud starts at `all` and Limit and Big Bet at NULL. Every structure, built-in included, can change it.

When it is set, an omitted or NULL supplied `anteType` is saved as the fixed type, an equal one is kept, and a different one is BAD_REQUEST; a structure fixed to `none` also rejects a supplied `ante` amount. The default is filled before the unchanged-version comparison, so resending the saved stakes keeps the version; the rejection runs only when a new version is written. Carried stakes and reused versions are neither checked nor rewritten, and changing the setting never rewrites saved stakes. The stake guard also asserts the `fixed_ante_type` it read, so a concurrent change returns CONFLICT. Migration `0084_fixed_ante_type` set built-in Stud to `all` and aligned the `ante_type` of every stake saved on it to `all`, so the stats stakes key does not split around the change.

### Cash versions

`cash_rule` contains nullable `ring_game_id`, nullable `parent_rule_id`, required `lineup_id`, nullable `min_buy_in`, `max_buy_in`, `table_size`, and `house_rules`, besides the common columns.

- `(ring_game_id, user_id) → ring_game(id, user_id)` CASCADE. A NULL master is valid only for an unlinked rule.
- `(lineup_id, user_id) → game_lineup(id, user_id)` NO ACTION.
- `(parent_rule_id, user_id) → cash_rule(id, user_id)` NO ACTION and `(parent_rule_id, ring_game_id) → cash_rule(id, ring_game_id)` NO ACTION. The second FK prevents a child belonging to another non-NULL master; the API also validates NULL-master cases, which SQLite's nullable composites cannot compare.
- UNIQUE `(id, ring_game_id)` and `(id, lineup_id)`, in addition to `(id, user_id)`.
- CHECK: buy-in bounds are nonnegative and `min_buy_in <= max_buy_in` when both exist; table size is 2–10. Text validation limits are owned by the API reference §2, not destructive DDL gates.

`cash_rule_stake` has PK `(rule_id, lineup_group_id)` and columns `user_id`, `lineup_id`, nullable `blind1`, `blind2`, `blind3`, `ante`, `ante_type`.

- `(rule_id, user_id) → cash_rule` CASCADE and `(rule_id, lineup_id) → cash_rule(id, lineup_id)` CASCADE.
- `(lineup_group_id, user_id) → game_lineup_group` NO ACTION and `(lineup_id, lineup_group_id) → game_lineup_group(lineup_id, id)` NO ACTION.
- All amounts are nonnegative integers; `ante_type` is NULL or `none | all | bb`. It is explicit, never inferred from the amount.

Exactly one stake row exists for every group of the version's lineup, even if every amount is NULL. The FKs prevent stakes from being attached to another lineup; API validation and a coverage audit prevent missing rows.

### Tournament versions, levels and prices

`tournament_rule` has nullable `tournament_id`, nullable `parent_rule_id`, required default `lineup_id`, nullable `starting_stack`, `table_size`, `bounty_amount`, and `house_rules`.

Its owner, lineup and parent references follow `cash_rule`: the master reference cascades; parent/lineup references use NO ACTION. Declare UNIQUE `(id, tournament_id)`, `(id, lineup_id)` and `(id, user_id)`. Parent references include both `(parent_rule_id, user_id)` and `(parent_rule_id, tournament_id)`. Stack and bounty are nonnegative; table size is 2–10. Text validation limits are owned by the API reference §2.

`tournament_rule_level` contains `id`, `user_id`, `rule_id`, `ordinal` (starting at 1), nullable displayed `level`, `is_break` (0/1), nullable `minutes` (at least 1), required effective `lineup_id`, `inherits_lineup` (0/1), and nullable `inherited_lineup_id`.

- `(rule_id, user_id) → tournament_rule` CASCADE; `(lineup_id, user_id) → game_lineup` NO ACTION.
- UNIQUE `(rule_id, ordinal)`, `(id, lineup_id)` and `(id, user_id)`.
- Inheritance is enforced by a **mirror column**, not by an API-only comparison:

  ```sql
  CHECK (
    (inherits_lineup = 1 AND inherited_lineup_id IS NOT NULL
      AND inherited_lineup_id = lineup_id)
    OR (inherits_lineup = 0 AND inherited_lineup_id IS NULL)
  )
  FOREIGN KEY (rule_id, inherited_lineup_id)
    REFERENCES tournament_rule(id, lineup_id) ON DELETE CASCADE
  ```

  An inheriting level therefore cannot store a lineup different from its version's default. An overriding level keeps its effective lineup but has no inheritance mirror. API `game: null` expresses inheritance; it never makes the persisted effective `lineup_id` NULL.

`tournament_rule_level_stake` has PK `(level_id, lineup_group_id)` and otherwise the cash stake shape. Its owner FKs are `(level_id, user_id) → tournament_rule_level` CASCADE and `(level_id, lineup_id) → tournament_rule_level(id, lineup_id)` CASCADE; its lineup-group references match the cash table. A non-break level has exactly one row per effective lineup group; a break has none. Tournament ante type is per **level × group** and can be NULL.

`tournament_rule_price` contains `id`, `user_id`, `rule_id`, `kind`, `asset_id`, `amount`, `fee`, nullable `chips`, `label`, and `ordinal`.

- `kind` is `entry | reentry | addon`.
- `asset_id` is NOT NULL: `(asset_id, user_id) → asset(id, user_id)` NO ACTION. There is no implicit “entry's currency” fallback.
- `(rule_id, user_id) → tournament_rule(id, user_id)` CASCADE; UNIQUE `(rule_id, ordinal)` and `(id, user_id)`.
- `amount` and `fee` are nonnegative integers in the paying asset's smallest unit; fee defaults to 0. `chips` is NULL or nonnegative. Label validation and omission semantics are owned by the API reference §2.
- A cash price and a ticket price are separate rows, even when both are `kind: entry`. Prices are written only as part of a whole tournament version.

The API reference §2 owns price inputs and generated-id semantics; clients do not assign price ids. `ledger_line.price_id` references `(id, user_id)` of this table with NO ACTION. Counts of purchases come from payment lines carrying a price id, not a stored count. Changing a rule does not rewrite prices on historical payment lines: those may keep the previous immutable version's price ids, while new payments select prices from the entry's current version. An addon price produces the canonical `chip_purchase` ledger role (and a fee line when needed); price kinds and ledger roles are distinct enums. Manual payments may omit priceId.

### Master and entry reference columns

Each master has `current_rule_id NOT NULL` and nullable `default_asset_id`:

- `(current_rule_id, user_id) → cash_rule(id, user_id)` / `tournament_rule(id, user_id)` NO ACTION. The API and structural audits additionally require the current version to belong to that master.
- `(default_asset_id, user_id) → asset(id, user_id)` NO ACTION. Deleting an asset never silently clears a master's default.
- Existing owner and room composites remain intact. Metadata such as name, memo and archive state stays on the master; every rule field moves to its current version.

Entry details reference their cash or tournament rule by ownership and master composites. Rule ids are required, including for unlinked entries, which have standalone rules. NULL-master parity is validated by the API and structural audits.

Indexes supporting rule and price references are defined in the [Drizzle schema](../../packages/db/src/schema/).

## Immutable writes and reuse

Published lineups, versions, levels, stakes and prices are immutable. Master creation assigns the new rule to its master within the same batch. No procedure patches an existing version or deletes its children to edit a structure. Parent master deletion may cascade through its unused aggregate; account deletion must also work.

`game` is exactly one of `{ variantId }`, `{ gameMixId }`, `{ lineupId }`; on a tournament level, `null` means inherit. Each stakes element names its `gameGroupId`, which the server checks against the resulting ordered group. Omitted stakes carry forward by `(game_group_id, ordinal among groups of that structure)`, never by absolute position.

- A variant produces one group with one variant.
- A mix is an unordered set of games. Writes store its variants in canonical order (game-group list order, then variant list order), so a mix's groups follow structure order and the same set always yields the same lineup. A mix saved before this rule keeps its stored order until its games are saved again; lineups bucket its variants by their current group in first-appearance order. Renames cannot reorder them. One mix per set of games per user: a write whose set another mix holds is CONFLICT.
- A lineup id reuses the immutable composition, including custom mixes with several groups of the same structure.
- On create, omitted game inherits from the linked master or uses the user's builtin NLH when unlinked. No API manufactures an archived stand-in master.

Reuse a lineup with the same signature (`game_mix_id`, ordered structures and ordered variant ids) from the request, current rule's whole structure, or linked master's whole structure. Do not globally deduplicate lineups; a lineup no version or level uses any more is collected (see [Archive and deletion](#archive-and-deletion)). Reuse an unchanged rule version only within the same master identity: its signature includes lineup, scalar fields, stakes, levels with inheritance and effective lineups, and prices. Saving unchanged content must not churn ids.

All referenced ids are ownership-checked with uniform FORBIDDEN, including asset, lineup, rule, level and price ids. Bulk ownership lookups are chunked, not N+1 queries. A new selection cannot introduce archived masters; reusing an existing lineup preserves archived games. A variant used by a non-archived mix cannot be archived.

A rule write is one `db.batch()`: insert lineups and their children, insert the new version, insert stakes/levels/level stakes/prices, then repoint the master and/or entry. If the default lineup changes, inheriting levels in the **new** version receive the new default and mirror; stakes carry forward by structure plus ordinal. Old versions remain untouched. Whole tournament writes replace the supplied structure atomically; levels have an explicit input maximum and inserts derive their chunk width from the declared row shape to stay under D1's 100-bind limit.

Master rule edits, pushes, and restores compare the current version against the version read when planning; a concurrent change causes CONFLICT and rolls back the whole batch, including newly inserted versions.

Tournament writes must stay within the D1 invocation budget, including auth/session reads and each batch statement; see [data-model.md](data-model.md).

There is no row-level edit facade over immutable versions. `tournament.create/update` and `createWithLevels/updateWithLevels` all use complete version bodies; the latter pair is exposed by MCP. Procedure details and omission semantics live in the API reference.

### Master ↔ entry operations

The `entry` and `live` routers expose these operations:

| Procedure | Atomic effect |
| --- | --- |
| `overrideRule { id, rule }` | Build/reuse a child version under the entry's existing master (or an unlinked child when unlinked), with the entry's current version as parent, and repoint only the entry. No `updateSnapshot` alias. |
| `applyMasterRule { id }` | Repoint the entry to its linked master's current version. |
| `pushRuleToMaster { id }` | Require a linked master; point its current rule at the entry's version when already under that master. If content must be copied under the destination master, insert an equal version with that master's current rule as parent, and repoint both. |
| `relink { id, ringGameId \| tournamentId, keepRule }` | Validate the destination's ownership and kind. With a destination and `keepRule: false`, adopt its current version. With `keepRule: true`, reuse the entry's version if already under that master, or its equal current version; otherwise copy the entry's version under the destination with its current version as parent. A null destination ignores `keepRule` and keeps or creates a standalone version. The link and rule id change in the same batch. |
| `restoreRule { id, masterId: Id \| null, ruleVersionId, masterRuleVersionId? }` | Restore the entry's master link and existing version in one batch; when supplied, also restore the master's current version in that batch. Versions must belong to that master (or be standalone when masterId is NULL), otherwise BAD_REQUEST. Archived masters and versions are allowed. |

Drift is **version id comparison**, not normalized field comparison: for a linked entry, `ruleDrift = ruleVersionId !== currentMasterRuleId`; an unlinked entry has no master drift. Applying or pushing rules makes the ids equal. Relinking with keepRule may intentionally leave drift even when some values happen to match.

`restoreRule` only repoints to existing versions; it creates no version and therefore restores the original ids and drift. It reverses overrideRule/applyMasterRule/pushRuleToMaster/relink; reversing createAndAssign also deletes the created master afterward. `ringGame.restoreRule` and `tournament.restoreRule` similarly repoint the master's current selection to an existing version owned by that master, without creating a version. These screen-only Undo operations are excluded from MCP.

The API rejects a live overrideRule/applyMasterRule/relink/restoreRule with BAD_REQUEST before any write if lowering tableSize would put an active table player or the self player outside the new seat range. `C-LINEUP-LIVE-SEATS` Validate the resulting version and folded seats together, not only the supplied partial rule.

Live seat validation guards the event snapshot and entry rule selection in the write batch. Seat assignments also guard the rule version used to validate table size, so either ordering of a concurrent seat change and table-size reduction fails with CONFLICT rather than leaving a seat outside the table.

## Reads, statistics and MCP

Master outputs include `defaultAssetId`, `currentRuleId`, nested `ruleVersion` and a `lineups` map. Entry/live outputs expose `ruleVersionId`, `currentMasterRuleId`, `ruleDrift`, nested `ruleVersion` and the same map. Rule and game inputs use the structured fields described above.

Hydrate each lineup once, keyed by id: `gameMixId`, display name, ordered groups (`gameGroupId`, optional stored name, ordered variants with id/label/shortLabel). Levels return inheritance (`game: null`) separately from their effective lineup. Names resolve through user-scoped joins, archived rows included. The display name is the saved mix's current label, the lone variant's label for one group/one variant, or the groups' short labels. Unnamed groups use the live game-group name and an ordinal when structures repeat. Hydration is batched.

Variant buckets use `mix:<id>` when a saved mix is present, `variant:<id>` for one group/one variant, and one Custom mix bucket otherwise. Tournaments use their version's default lineup, not a particular level's. A lineup with exactly **one group** has a usable BB from its stake row, including single-structure mixes such as NLH/PLO; multi-group lineups have no single BB. See data-model.md §12 for the formulas and population.

Tools use the exact router schemas. Game inputs follow list-then-id via `game_variant_list` / `game_mix_list`; descriptions explain the group/stakes coupling, whole tournament replacement, inherited levels, required price assets and per-level/group ante type. No master delete is exposed through MCP. The API reference owns the final tool names and exposure decisions.

## Stakes editor (web)

The shared stakes parts live in `apps/web/src/features/games/components/` (`GameField`, `StakesFields`, `AnteTypeBulk`) with their pure rules in `features/games/utils/stakes.ts`. Rooms, the manual wizard and live editing compose them; they keep the server rules above on the client so a user never loses typed amounts or sends a stake the API rejects.

- **State.** The editor holds one draft per lineup group, in group order. Each draft carries its `gameGroupId`, optional stored name and variant ids, plus amounts as text and the chosen `anteType` (NULL until chosen).
- **Slots.** A variant gives one group. A mix buckets its stored games by each variant's current group in first-appearance order, which is the order the server writes and checks. A reused lineup keeps its stored groups and names.
- **Changing the game** reseeds by `(gameGroupId, occurrence among groups of that structure)` — the server's carry rule — so a remaining structure keeps its amounts and two groups of one structure never swap them. A new group starts empty with the structure's `fixedAnteType`.
- **Names.** A stored group name wins; otherwise the structure label, numbered (`Limit 1`, `Limit 2`) when the structure repeats, as the server hydrates it.
- **Fields.** Only labeled blinds render, required exactly when the structure marks them; unlabeled fields are always sent as NULL. Amounts validate the whole string as a nonnegative safe integer (`100.5`, `1a` and `Infinity` are rejected, never truncated); the "Enter the …" errors for required blinds appear once the parent form has tried to submit.
- **Ante.** A structure with `fixedAnteType` shows its type selected and locked, with "Set by the structure.". The amount is enabled only for `bb` / `all`; choosing None clears it, switching between `bb` and `all` keeps it, and the payload sends `ante: null` unless the type pays.
- **Tournaments.** The ante-type bulk control applies one type to a structure on every non-break level, through the same clearing rule. It shows Mixed, with the level ranges of each type, only for a structure without a fixed type whose levels differ.
- **Game picker.** It offers only active games and mixes; the field still shows an archived game already saved on the rule.

## Archive and deletion

Game-master lists support archive/restore and `includeArchived`. Default lists exclude archived rows; existing rule hydration always resolves them. Labels remain unique among archived rows too. A conflicting create can guide the caller to restore. Delete returns CONFLICT when a variant, mix or group is referenced; group guards count both variants and stored lineup groups. Archived rows are not offered for new selections.

A ring game or tournament referenced by an entry, by an entry's version, or through a historical price cannot be deleted; archive it instead. An unused master may be deleted: versions belong to its aggregate and cascade with their children. API guards prevent raw FK errors; the NO ACTION references remain the DB backstop. Room deletion must check referenced descendants as well. Account deletion succeeds because references use NO ACTION rather than RESTRICT.

### Unreachable versions and lineups

A version stays after nothing selects it, because `restoreRule` (Undo) points back to the old id. The API therefore defines reachability instead of deleting at the moment a version is left:

- A **root** version is a master's current version, a version an entry keeps, or a tournament version whose price a ledger line or a `play_event` payload `priceId` names.
- A **reachable** version is a root or an ancestor of one through `parent_rule_id` (the parent FK needs it).
- Every other version is unreachable, and so is a lineup that no version or level uses.

`collectUnreachableRules` (`packages/api/src/services/rule-collection.ts`) deletes the user's unreachable versions, with their stakes, levels and prices, and then the unused lineups. It runs before every reference check that counts versions or lineups (`asset.delete` and kind/decimals changes, `gameVariant.delete`, `gameGroup.delete`, `gameMix.delete`, `ringGame.delete`, `tournament.delete`), so a version nothing reaches never blocks one of them, and after `entry.delete` and `live.discard`, which have no Undo. `restoreRule` only repoints and collects nothing, so a version it leaves can still be restored again until one of those calls runs. Collection also removes rows left before it existed, without a migration. `asset.list` counts a price toward `isReferenced` only while its version is reachable, the same answer `asset.delete` gives. The blind-label guard counts only root versions, so an ancestor kept for its child does not lock a label.

A version left within the six-second Undo window can be collected by one of those calls running in between; the Undo then fails with "Couldn't undo". An audit that requires zero unreachable rows is not possible, because versions are correctly unreachable during that window.

