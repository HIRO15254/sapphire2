# Entries and Live Editing

The participation model is an `entry` with one or more `play_session` days. Manual entries store ended days and payments directly; live entries derive their state and event-sourced ledger lines from `play_event`. The authoritative API contracts are in [api.md](api.md), and projection and undo rules are in [data-model.md](data-model.md) §13.

## Lifecycle and projection

`live.create` starts an entry and its first day. Events are ordered by `(occurred_at, sort_order, id)` and the projector folds them into the entry, its days, details and event-sourced ledger lines. Event mutation and projection are committed together in one D1 batch. Each payment carries its own asset; projected signed ledger quantities determine the result. Manual lines are not replaced by the live projector.

A day may end held or bagged while the entry remains open. `startNextPlay` creates the next day; tournament re-entry payments belong to its start event. `complete` settles the entry. Ended days cannot receive ordinary events. `undoEndPlay` and `undoStartNextPlay` provide constrained reversal without silently discarding dependent facts. The database permits at most one unfinished play session per user.

## Editing and ownership

`entry.update` rejects event-derived fields on live-linked entries. Event changes through live operations validate and reproject; they do not patch derived results directly. Chip add/remove event amounts are bounded by `signedLedgerQuantitySchema`, matching the ledger quantity limit. Event reads return registry-parsed payloads, falling back to stored JSON if parsing fails. Event payload inputs reject undeclared keys, but the registry that reads stored payloads does not: events that migration 0070 kept in their v1 form may carry keys outside the schema, and a strict read would leave their entries unprojectable. Ownership checks include nested assets, prices, players and hand links. `all_in` hand links must belong to the same play session. Table occupancy is folded from player events, including the user's self player for Hero.

A live entry's lifecycle facts have no edit path: `playEvent.update` / `delete` refuse `session_start`, `day_end` and `session_end`, `entry.update` refuses its days, money, times and results, and `live.update` changes only `assetId`, `memo` and `roomId`. A mistyped start buy-in or start time, or a wrong stack on a day before the last, can be corrected only by discarding the entry; `undoEndPlay` and `undoStartNextPlay` reverse just the last step. After `undoEndPlay`, a `complete` without `occurredAt` stamps the new end time, not the undone one. `startNextPlay` takes no `timerStartedAt`, unlike `live.create`.

Entries retain immutable rule-version references. Rule changes create or select versions through the entry/live rule operations rather than mutating the master or an old snapshot. Archived masters remain resolvable for historical reads. Manual updates replace the submitted complete days and payments atomically; see the API reference for precise replacement and validation semantics.

## Progress and statistics

Tournament progress is folded server-side from events, including cumulative purchase counts and later purchases. Charts consume the returned progress instead of recomputing it. Statistics include settled entries only and use ledger valuation; see [statistics.md](statistics.md). Hand count and dealer button are represented by hand rows, not a separate session counter.
