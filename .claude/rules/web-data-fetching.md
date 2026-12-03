---
paths:
  - "apps/web/**"
---

# Data Fetching & Optimistic Updates

All tRPC query and mutation work lives inside custom hooks (never in components — see [`web-hooks-separation.md`](web-hooks-separation.md)).

## Optimistic updates must use the shared helpers

Use [`apps/web/src/utils/optimistic-update.ts`](../../apps/web/src/utils/optimistic-update.ts):

- `snapshotQuery` / `snapshotQueries` — capture rollback state before the optimistic write.
- `cancelTargets` — cancel in-flight queries on the same keys.
- `createOptimisticId` — create prefixed, collision-resistant temporary ids; never build optimistic ids from wall-clock time.
- `beginOptimisticQueryUpdate` — coordinate overlapping writes to one query in submission order. Every optimistic writer to that coordinated query, including a create that only invalidates, must participate. Replay functions must be synchronous, deterministic, immutable, idempotent against server data that already contains the write, and only update that query. The group rebases its rollback state on successful refetches and authoritative cache replacements, then reapplies the remaining projections. Infinite-query page loads retain their server baselines separately from optimistic existing pages, so paging remains available during mutations. Refetch after the last `settle` returns true; repeated settlement and handles from removed queries return false without changing data. Initial apply errors restore the prior cache and release their entry; a replay error discards that projection while the real mutation remains pending. See [the design notes](../../docs/design/testing-and-tooling.md#rollback-and-overlapping-mutations); no current screen uses it since SA2-387 deleted the old session and currency hooks. This prevents failed mutations from erasing other edits, newly loaded pages, or newer server data.
- `restoreSnapshots` — call from `onError`. It restores fetched data and returns an entry the optimistic write created to unfetched.
- `invalidateTargets` — call from `onSettled` with an array of targets.
- `updateInfiniteQueryItems` — optimistically `map` (edit) / `filter` (delete) the items of every page in a `useInfiniteQuery` cache entry while preserving the page envelope.
- `prependInfiniteQueryItem` — optimistically prepend a new item to the first page of a `useInfiniteQuery` entry.
- `updateQueryEntity` — shallow-merge a `patch` (partial object, or a function of the current entity) into a **single-object** query cache entry; no-ops when the entry is unfetched.
- `updateQueryItems` — `map` (edit) / `filter` (delete) a **plain-array** (`TItem[]`) query cache entry; no-ops when unfetched.

The helpers' contracts, including overlapping writes against a live `InfiniteQueryObserver`, are pinned in [`optimistic-update.test.ts`](../../apps/web/src/utils/__tests__/optimistic-update.test.ts) and [`optimistic-query-updates.test.ts`](../../apps/web/src/utils/__tests__/optimistic-query-updates.test.ts).

For coordinated creates, build temporary rows once outside the replay callback. Before settlement, use the handle's `replaceApply` to reconcile a server-assigned ID and replay the group immediately; preserve an existing server row with that ID on any page instead of inserting another row or overwriting joined fields. A failed replacement discards only that projection. Keep projections and rollback bound to the starting query key, but invalidate every query variant the write can affect. For overlapping list filters, invalidate the procedure's `pathKey()`; for distinct ledger lists, retain the starting key in mutation context for targeted invalidation. Never choose invalidation targets solely from the selection at completion. The helper tests cover confirmation, paging, and overlapping failures; each consuming hook's tests must cover selection changes.

For procedure-wide invalidation, use tRPC's `pathKey()` or `pathFilter()`. `queryKey()` and `queryOptions().queryKey` include `type: "query"` and do not match infinite queries. Use `infiniteQueryOptions` for infinite-list reads and the procedure's `pathKey()` for invalidation. Handmade mock keys previously hid this mismatch; cache tests must obtain these key relationships from the real options proxy.

**Do not** hand-roll `queryClient.setQueryData` + `invalidateQueries` chains, even inside hooks (SA2-162 tracks migrating the remaining legacy call sites). If a case is not covered by the helpers, extend the helpers instead of bypassing them.

## Optimistic-update pitfalls (each caused a shipped bug)

- **Clearing a field**: `null` means "cleared" — merging with `updated.memo ?? old.memo` resurrects the old value. Use `updateQueryEntity`'s function-form patch and decide by key presence, not nullish-ness (SA2-132).
- **Optimistic ids**: use `createOptimisticId(prefix)`. Wall-clock ids collide within one millisecond and corrupt keyed rendering (SA2-143).
- **Edit ≠ create**: do not reuse create-oriented aggregation logic in an update mutation's `onMutate` — edited events double-counted EV and dropped deltas (SA2-147).
- **Polling coexistence**: with `refetchInterval` active, one `cancelTargets` in `onMutate` is not enough — a poll landing mid-mutation overwrites the optimistic state. Pause the poll (or guard the overwrite) until `onSettled` (SA2-152).
- **Invalidation completeness**: if the server recalculates derived state, invalidate the queries that render that state too, not just the entity you mutated (SA2-167).
- **Local optimistic state**: an optimistic local state (not only the query cache) is rolled back in `onError`. A failed `markViewed` left the release marked viewed until reload (SA2-562).

## Paginated lists use `useInfiniteQuery`

For cursor-paginated tRPC procedures (`{ items, nextCursor }`), drive the list with `trpc.<proc>.infiniteQueryOptions(input, { getNextPageParam: (last) => last.nextCursor })` + `useInfiniteQuery` — not `useQuery` plus a local-state accumulator. Keeping every page in one cache entry means a focus / reconnect / invalidate refetch re-fetches all loaded pages instead of collapsing back to page 1, and `fetchNextPage()` replaces hand-rolled load-more state.

## Persisted cache & sign-out

The query cache is persisted to IndexedDB (24h) and keyed by procedure name, not per-user.

- **Every sign-out entry point calls [`useSignOut`](../../apps/web/src/shared/hooks/use-sign-out.ts)** — never `authClient.signOut` directly. It clears the in-memory cache and the persisted store so the next account on a shared device cannot see the previous user's data (SA2-159).
- When a change alters a procedure's **output shape**, remember deployed clients rehydrate up to 24h of old-shaped cache into the new code — coordinate a `buster` / cache-invalidation strategy in the persister config (SA2-154).

## Session and auth client calls

- Read the session only through [`apps/web/src/shared/lib/session.ts`](../../apps/web/src/shared/lib/session.ts) (`sessionQueryOptions()` in components, `resolveSession(queryClient)` in route `beforeLoad`). It caches the result under `["auth", "session"]`, never persisted, and returns `authenticated` / `signed-out` / `unavailable`. Only `signed-out` may redirect to `/login`; `unavailable` (rejected, 5 s timeout, or error response) keeps the user in the app on the persisted cache. Why: a dropped `get-session` request signed users out of a working offline app and every navigation waited on the network (SA2-477, SA2-495). `check:rules` rejects `authClient.getSession` / `useSession` elsewhere and `navigator.onLine` in `routes/`.
- Pass every `authClient` call straight to `runAuthRequest` ([`apps/web/src/shared/lib/auth-request.ts`](../../apps/web/src/shared/lib/auth-request.ts)) and branch on `ok` / `error` / `unreachable`. Show `unreachable` with `AUTH_UNREACHABLE_MESSAGE` in the place the screen shows its other failures. Why: better-fetch resolves error responses but rejects network failures, so screens either spun forever or showed an empty success state (SA2-505, SA2-536). `check:rules` rejects an `authClient.<x>(` call that is not the argument of `runAuthRequest(`.
- `/login` reads the OAuth continuation from `window.location.search` only through `features/auth/utils/login-continuation.ts`; `check:rules` rejects `useSearch` / `location.search` elsewhere in `routes/login.tsx` and `features/auth` (SA2-517).

The design is in [`docs/design/web-platform.md`](../../docs/design/web-platform.md) ("Session resolution", "Auth client requests").

## Mutation hook shape

Return `{ on*Handler, is*Pending, error, … }`. Keep optimistic state changes isolated inside the mutation's `onMutate`; never leak `queryClient` calls to components.

For user-visible mutations, use `useUndoableMutation` with the existing optimistic callbacks and an inverse built from the rollback snapshot. In a form hook, await `mutateAsync` in `onSubmit`; close the sheet and reset only after success. On rejection keep the sheet and its values intact; `FormSheet` disables Save and sets `aria-busy` while pending. Hard deletes and `entry.update` removing a Day use destructive feedback without Undo.

An async result is applied only to the target it started on: capture the target before awaiting and clear UI state with a functional update that checks it still matches; a sheet ignores results that arrive after it was closed. Why: a finished rename closed the rename sheet of another passkey (SA2-663).

`useUndoableMutation` keeps one live Undo offer per hook instance (the next write withdraws the previous one), runs the inverse as a tracked mutation included in `isPending`, and does not refresh queries for the inverse: the caller's inverse refreshes the queries it changes. Use `failureTitle` when the action has a better failure title than the generic one. Why: undoing an older write reverted the newer one (SA2-663, SA2-562).
