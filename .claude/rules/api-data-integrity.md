---
paths:
  - "packages/api/**"
  - "packages/db/**"
---

# API Data Integrity (Zod Inputs & D1 Writes)

Why this file exists: the Fable review found a cluster of data-corruption bugs from permissive input schemas and D1-specific write hazards (SA2-115, 116, 136, 148, 150, 151, 156, 161, 165).

## Zod input conventions

- **Money, chip, and count fields default to `z.number().int().min(0)`.** A bare `z.number()` let negative chip costs inflate P/L (SA2-136) and non-integer `wins` corrupt EV stats (SA2-156). Deviate only with a `// NOTE(rule): api-data-integrity.md — <why>` comment ([comments.md](comments.md)).
- **Cross-field constraints go on `create` AND `update`.** `placement <= totalEntries` existed only on create, so update could persist "50th of 10" (SA2-161). When adding a `.refine`, grep for the sibling procedure and apply it there too.
- **Write-side and read-side schemas must be the same object.** `initialBuyIn` was accepted as a decimal on create but re-read through a payload schema requiring `.int()`, making the session permanently unreadable (SA2-148). If a stored payload is later re-`parse`d, validate the write with that exact schema — never a looser inline copy.
- **Input objects are strict, and timestamps use the shared instant schemas.** Declare every procedure input object, nested ones and union branches included, with `z.strictObject` (or `.strict()` on a shared object), so a misspelled key is a `BAD_REQUEST` naming it rather than a success with a narrower effect: a misspelled stats filter returned unfiltered totals to an MCP client (SA2-532). A numeric input whose name ends in `At` is `instantSchema` (Unix seconds up to 9999-12-31, so milliseconds are rejected) or `pastInstantSchema` (also at most server now + 60 s) from [`packages/api/src/lib/instant.ts`](../../packages/api/src/lib/instant.ts) (SA2-618). [`input-schema-contract.test.ts`](../../packages/api/src/__tests__/input-schema-contract.test.ts) walks every `appRouter` input and fails on either. Payload schemas that read stored rows (`packages/db/src/constants/play-event-payloads.ts`) stay non-strict; give the input a strict variant (`paymentsInputSchema`, `.strict()`) instead.
- **Decide omitted values by an explicit id, marker or refine, never by position or emptiness.** Tournament levels carried blinds from the old level at the same index, and the game-master seed treated "owns no rows" as "never seeded" (SA2-587). An omitted value either keeps the stored value it names by id, is rejected, or is documented as empty; a destructive omission needs an explicit list (e.g. `entry.update.removedPlaySessionIds`, SA2-657).
- **Default event times with `eventInstant`.** An omitted event time is the later of server now and the latest event of the target play, so it never lands before an explicit time written up to 60 s ahead (SA2-493); `scripts/check-rules.ts` rejects stamping `occurredAt` from the server clock directly.

## D1 write hazards

- **100 bound parameters per statement.** A multi-row `.insert().values(rows)` binds `rows × columns` params; ≥12 blind-level rows blew the limit and — because the preceding DELETE had already committed — destroyed the data (SA2-115). Use the shared helpers in [`packages/api/src/lib/batch.ts`](../../packages/api/src/lib/batch.ts): `chunkForInsert` for inserts, `selectInChunks` for `IN (…)` selects. Derive the width from the row shape (`Object.keys(rows[0]).length`) so adding a column cannot silently overflow the cap.
- **Multi-statement writes go through `db.batch()`** so they commit atomically. Sequential awaited statements auto-commit one by one and a mid-way failure strands partial state (SA2-116). DELETE-then-reINSERT is the highest-risk shape — always batch it.
- **Reassert earlier reads at write time.** If a write depends on facts read in an earlier statement, assert them inside the write batch with `guardStatement`, and write an UPDATE/DELETE of a row read earlier with `casUpdate(db, name, statement, expectedRows?)`, which keeps the statement and its changed-rows guard adjacent (SA2-526). Run every write batch through `runGuardedBatch` (or `guardedBatch` when the batch results are needed): it maps write-guard failures and foreign-key failures (a referenced row deleted concurrently) to the documented `CONFLICT`. `scripts/check-rules.ts` rejects a raw `db.batch(` / `runBatch(` in `packages/api/src/{routers,services}` (SA2-436, SA2-526, SA2-659).
- **Play-event append order is allocated inside the INSERT.** Use `planAppend` in [`packages/api/src/services/entry-live-writes.ts`](../../packages/api/src/services/entry-live-writes.ts) for `play_event`; never `SELECT MAX(sortOrder)` (or a max computed from rows read earlier) and then INSERT, because concurrent appenders can choose the same value (SA2-196). The `(entry_id, sort_order)` unique index is the backstop. Fixed sort-order ranges are allowed only within one atomic replacement batch, such as the first event of a new live entry.
- **Cascade-aware deletes.** Before writing a `delete` procedure, read the schema for `onDelete: "cascade"` on referencing FKs. A historical currency deletion silently cascade-deleted generated transactions (SA2-165). Either guard ("in use → reject") or make the cascade an explicit, documented decision.

## List endpoints

- **No N+1.** Fetch child rows for a page with one `inArray(parentId, ids)` query (chunked via `selectInChunks`), not one query per row — per-query latency dominates on D1 (SA2-151).
- **Keyset pagination** returns `{ items, nextCursor: string | null }` with an opaque cursor from `encodeCursor` / `decodeCursor` in [`packages/api/src/lib/cursor.ts`](../../packages/api/src/lib/cursor.ts) that carries the complete ordering tuple and its list scope (fetch `limit + 1` to detect the next page). The comparison must (a) survive the cursor row being deleted (a subquery returning `NULL` silently ends paging, SA2-150), (b) break ties on `id`, and (c) carry the caller's ownership scope (see [`api-security.md`](api-security.md)).
