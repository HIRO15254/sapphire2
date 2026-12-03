# Web Platform Design

Cross-cutting design decisions for the web client (`apps/web`) and the platform surfaces it couples to: the persisted query cache, routing shell, PWA manifest, env bootstrap, the filter-presets feature (owned by this doc end to end, including its `packages/db` / `packages/api` halves), shared UI primitives, formatters, and the location/maps pipeline. Feature-specific session, statistics, and game-master design lives in [`sessions-and-live-editing.md`](sessions-and-live-editing.md), [`statistics.md`](statistics.md), and [`game-masters.md`](game-masters.md). Imperative rules for day-to-day web work live in [`.claude/rules/web-ui.md`](../../.claude/rules/web-ui.md), [`.claude/rules/web-forms.md`](../../.claude/rules/web-forms.md), [`.claude/rules/web-theme.md`](../../.claude/rules/web-theme.md), [`.claude/rules/web-data-fetching.md`](../../.claude/rules/web-data-fetching.md), and [`.claude/rules/datetime-and-numbers.md`](../../.claude/rules/datetime-and-numbers.md) — this doc adds the deeper why, not a restatement.

Historical context for these decisions is retained in the [web platform history](../archive/web-platform-history.md).

## Persisted query cache and the cache buster

Successful tRPC queries are persisted to IndexedDB (store key `sapphire2-query-cache`) with `maxAge` of 24 hours and restored on boot. A client can therefore rehydrate old-shaped cache into new code until each query refetches.

The mitigation is the persister `buster` string in [`apps/web/src/main.tsx`](../../apps/web/src/main.tsx): bumping it discards the entire persisted cache on the next load. **Invariant: any release whose server changes alter a procedure's output shape or value semantics must bump the buster in the same change.** The bump procedure is kept at the code site as the repo's **only** `NOTE(ops)` comment, because main.tsx is exactly the file a release-time editor sees.

The current buster is `2026-12-u03-assets`. TanStack's restore checks the buster before hydration and calls `removeClient()` on mismatch; the browser persistence spec seeds an old-shaped IndexedDB record and checks it is discarded on signed-in startup.

The persister stores the cache as JSON, which turns an infinite query's first page param (`undefined`) into `null`. tRPC sends any page param that is not `undefined` as `cursor`, and the paginated procedures accept `cursor?: string`, so the first refetch after a reload failed with `BAD_REQUEST` and the asset history showed its load error (SA2-712). `deserializePersistedClient` ([`query-persistence.ts`](../../apps/web/src/utils/query-persistence.ts)) turns `null` page params back into `undefined` on restore; TanStack ends paging on a `null` next param, so a stored `null` can only be the first page.

Not every output change needs a bump: a *gained* field whose absence fails safe can ride out the 24h window — e.g. the P&L graph's `evRecorded` flag rehydrates as absent, reads as "no recorded EV", and merely hides the EV toggle until the refetch lands (see [`statistics.md`](statistics.md)). Bump when stale data would render *wrong*, not merely *less*.

### Old clients and new servers

The buster protects new code from old cache; it does nothing for an old bundle talking to a new server. The service worker uses `registerType: 'prompt'`, so a client keeps its bundle until the user reloads. [`usePwaUpdate`](../../apps/web/src/shared/hooks/use-pwa-update.ts) therefore checks for a new service worker every hour and whenever the app returns to the foreground, and shows "An update is available" with a Reload action as a toast that stays until it is used or dismissed. A procedure change that an old bundle cannot survive must stay backward compatible until clients have had that prompt.

### Offline behavior

Offline, the app shows the persisted cache read-only. Writes are not queued: mutations run with `networkMode: 'offlineFirst'` and no retry, so a write attempted offline fails at once with its normal failure toast, and nothing is replayed on reconnect. The shell's status bar says "Offline — showing saved data" and "Back online"; it promises no sync (SA2-628). Queuing offline writes would need mutation defaults, a retry policy, `resumePausedMutations` on restore and a wipe of paused mutations on sign-out; it is not built.

### Sign-out data wipe

The persisted cache is keyed only by procedure name, **not per-user**. Two-part wipe in [`apps/web/src/utils/trpc.ts`](../../apps/web/src/utils/trpc.ts) (`clearPersistedQueryCache`): `queryClient.clear()` removes what is currently in memory, and `persister.removeClient()` deletes the persisted store so nothing rehydrates on the next load.

- **No snapshot taken during the wipe carries queries.** `clear()` removes queries one at a time and each removal triggers a persist save; its IndexedDB write can land after the delete, carrying the queries not yet removed. The wipe therefore runs inside `withPersistenceSuspended` ([`query-persistence.ts`](../../apps/web/src/utils/query-persistence.ts)): while it is active `shouldPersistQuery` admits nothing, so every save taken during the wipe — the throttled trailing one included — is empty. Persistence resumes when the delete settles.
- **Every sign-out entry point routes through the shared [`useSignOut`](../../apps/web/src/shared/hooks/use-sign-out.ts) hook**, which awaits Better Auth's `signOut` with the button disabled while it is pending. On success it wipes, then navigates home. When the server answers with an error it still wipes, stays, and shows "Couldn't sign out". When the request never reaches the server (offline) it shows the same toast and keeps the cache: the session is still valid, so the user is still signed in.
- The wipe is deliberately best-effort: a failed IndexedDB delete must not block navigating the user away.
- Only the Sign out button wipes today; a session that ends another way (expiry, revocation, another tab) leaves the cache until SA2-684 ties it to its owner.

## Routing shell and MCP OAuth login continuation

- **Authenticated navigation**: Home, Sessions, Stats, Assets and More form the bottom tabs; More is current for its Library (Rooms, Games, Players, Tags) and App (Settings) destinations. The app is mobile only: a viewport at least 768px wide and 500px tall shows the authenticated shell's "Use on your phone" blocker instead of the app. The height condition keeps landscape phones (about 780–930px wide but under 450px tall) in the app; without it, rotating a phone replaced the app with the blocker and unmounted the open page (SA2-545). The blocker shows the signed-in email and a Sign out button, because `/login` sits outside the shell and a desktop browser that signed in (often through MCP OAuth) has no other way to end the session. Unimplemented destinations remain links and resolve to the router's not-found fallback.
- **Desktop detection**: [`useIsDesktop`](../../apps/web/src/shared/hooks/use-is-desktop.ts) owns the query, and [`useMediaQuery`](../../apps/web/src/shared/hooks/use-media-query.ts) reads `matchMedia` through `useSyncExternalStore`, so the first render already has the real value. The earlier effect-based hook returned `false` for one commit, which mounted the mobile tree on desktop and let the update-notes sheet mark the latest release viewed behind the blocker. `check:rules` rejects `matchMedia(` outside `use-media-query.ts` and a `(min-width:` query outside `use-is-desktop.ts`.
- **Session resolution**: every session read goes through [`shared/lib/session.ts`](../../apps/web/src/shared/lib/session.ts) (`check:rules` rejects `authClient.getSession` / `useSession` elsewhere). It caches the result in the query client under `["auth", "session"]`, outside the tRPC keys and never persisted. A signed-in result stays fresh for 60 seconds, so tab switches do not wait on `get-session`; signed-out and unavailable results are fetched again on the next navigation, so sign-in needs no cache reset. Any tRPC `UNAUTHORIZED` invalidates it, and the sign-out wipe clears it. The root guard skips preloads.
- **Three outcomes**: `authenticated`, `signed-out` (the server answered with no session), and `unavailable` (the request was rejected, took longer than 5 seconds, or got an error response). Only `signed-out` redirects to `/login`. `unavailable` keeps the user in the app on the persisted cache, the same as offline; the guard does not read `navigator.onLine`, which stays true behind a captive portal or when the API is down (`check:rules` rejects it in routes). `/login` shows the form for `unavailable`. The route error screen offers Try again (`router.invalidate()`) next to Go to Home.
- **Auth client requests**: every `authClient` call is wrapped in [`runAuthRequest`](../../apps/web/src/shared/lib/auth-request.ts), which returns `ok`, `error` (an error response; better-fetch resolves those instead of throwing) or `unreachable` (the request was rejected). Each screen shows `unreachable` as "Couldn't reach the server. Check your connection and try again." in the place it shows its other failures. `check:rules` rejects an `authClient` call that is not the argument of `runAuthRequest`.
- **Route table**: `/`, `/more`, `/settings`, and `/login` exist. Unimplemented destinations resolve to the router's not-found fallback, including the Home live action at `/live/new`. Routes are split automatically at build time.
- **Back navigation** returns to the previous router history entry, preserving its search parameters; a cold entry navigates to its supplied fallback.

- **MCP OAuth login continuation**: when better-auth's authorize endpoint sees an unauthenticated user, it redirects to this app's `/login` carrying the original authorize query ([`apps/web/src/routes/login.tsx`](../../apps/web/src/routes/login.tsx) parks it, and social sign-in preserves it mid-OAuth) so the authorize flow can resume after sign-in.
- **Open-redirect closure invariant (security)**: after sign-in, [`resolveMcpAuthorizeRedirect`](../../apps/web/src/features/auth/utils/oauth-redirect.ts) sends the browser back to the **server's** MCP authorize endpoint — *never to any URL taken from the query itself*. The destination is fixed and only allowlisted OAuth parameters are forwarded; the helper returns the absolute authorize URL with the OAuth query re-attached, or `null` when the current query is not an OAuth authorize request. Any change that starts deriving the redirect target from query data reopens the open-redirect vector this design closes. The server-side OAuth provider design lives in [`mcp-and-oauth.md`](mcp-and-oauth.md).

## PWA manifest

`start_url` **must reference a route that actually exists in the generated route tree** (`src/routeTree.gen.ts`); `"/"` is the always-reachable entry point. A regression guard derives the real routes from `routeTree.gen.ts` (see [`testing-and-tooling.md`](testing-and-tooling.md)).

`background_color` matches `theme_color` (the dark default theme) so an installed app does not flash a white splash. The description lives in the manifest and in `index.html`, the only document head; the root route declares no `head()`. Both font families are runtime-cached by the service worker (Workbox does not precache `woff2`), so IDs and figures keep JetBrains Mono offline.

## Environment access (lazy `env` proxy)

[`packages/env/src/web.ts`](../../packages/env/src/web.ts) exports a lazy `env` proxy — `createEnv` validation runs on **first access**, not at import time. Moving validation back to module scope breaks every consumer (tests, static type tooling) that imports the module outside Vite, where `import.meta.env` is absent.

## Filter presets

Saved filter presets store the filter state of one screen (sessions list, statistics) for later reapply. This section is the authoritative home for the feature's design across all layers.

### Storage and payload schemas

- One JSON `payload` per preset row on `filter_preset.payload` ([`packages/db/src/schema/filter-preset.ts`](../../packages/db/src/schema/filter-preset.ts)). The **shared write=read Zod schemas** live in [`packages/db/src/schemas/filter-preset.ts`](../../packages/db/src/schemas/filter-preset.ts): db, api, and web must all validate through these exact objects, never a looser inline copy (see [`.claude/rules/api-data-integrity.md`](../../.claude/rules/api-data-integrity.md)).
- **Per-screen validation.** Both payloads use the shared statistics filter fields: `kind`, `roomId`, `dateFrom`/`dateTo`, entry and tournament tag IDs, `assetId`, `valuation`, `baseAssetId`, and `normalized`, plus optional `period`. Unknown keys are rejected. Statistics requires exactly one mode (`assetId`, `valuation`, or `normalized: true`); sessions permits no mode, but rejects conflicting modes. `baseAssetId` requires `valuation`. The `update` procedure re-validates a provided payload against the **stored row's** `screenKey`.
- **Layering:** `packages/db` cannot import the screen-owned period vocabulary from `apps/web`, so the shared schema accepts any non-empty period string up to 30 characters. Future screens applying presets must handle unrecognized periods gracefully.

### Default-preset scoping

At most one default preset per (user, screen). The `setDefault` procedure in [`packages/api/src/routers/filter-preset.ts`](../../packages/api/src/routers/filter-preset.ts) clears every **other** row for the exact `(userId, screenKey)` pair — scoped by **both**, so it can never clear another user's default nor the same user's default on another screen. The unique-index/TOCTOU backstop belongs to [`data-integrity.md`](data-integrity.md).

Default changes are guarded atomically against a target deleted after authorization. `setDefault` rolls back the clearing of other presets if the target no longer exists; `clearDefault` likewise rejects a stale target. Both report `CONFLICT` for that race, while an initially missing or foreign target remains `FORBIDDEN`. Idempotent requests also check that the observed default state still holds before returning.

## Mutation feedback, Undo and load failures

The shared `useUndoableMutation` hook preserves the caller's optimistic callbacks and uses one toast for the write and its outcome. A successful reversible write offers Undo for six seconds; Undo sends the caller's compensating request using the original variables, result and optimistic rollback context. It never offers redo. Hard deletes and an entry update that removes a Day use destructive feedback without Undo. `failureTitle` replaces the generic failure title when the action has a better name (MCP clients show "Couldn't disconnect"). A caller may also map a known rejection to its own failure title and description (`failure`), such as the Games screen's “Couldn’t archive …” with the reason the server enforces; other errors keep the generic failure toast. The inverse table and conflict semantics are in [the API contract](api.md#undo); last-writer-wins is not optimistic concurrency control.

- **One live Undo offer per hook instance.** Starting the next write withdraws the previous offer and closes its toast. The documented inverses are only correct against the latest write (a second favorite toggle, previous values, `hand.undoLast`), so undoing an older write silently reverted the newer one (SA2-663).
- **The inverse is a tracked mutation.** It runs through a second `useMutation`, so the global concurrent-change handler sees it and the hook's `isPending` stays true until it settles; a form cannot send a new save while Undo is running. The hook does not know which queries the inverse changes: the caller's inverse refreshes them itself (for example by awaiting `invalidateTargets` on the same targets as the forward write's `onSettled`).
- **Toasts stay clickable over sheets.** An open Radix modal (every Drawer and Dialog) sets `pointer-events: none` on `body`, and the toaster inherits it, so a tap on Undo while a sheet is open went through to the sheet underneath. The toast card sets `pointer-events: auto` (`TOAST_CARD_CLASS`); the tag picker shows "Tag added" with Undo while it stays open (SA2-720).

Forms should await mutations before closing or resetting so a rejected write retains input for retry. Query failures should render inline rather than by a global cache toast: `FORBIDDEN` and `NOT_FOUND` map to the not-found state, and other failures to the retryable state. A loading query must not show an empty or not-found state.

An async result is applied only to the target it started on. A handler captures its target before awaiting and clears UI state with a functional update that checks the target still matches; a sheet ignores results that arrive after it was closed (SA2-663: a finished rename closed the rename sheet of another passkey, and a canceled passkey ceremony left an error in the next sheet).

## Form sheets and the external-submit `form=` contract

The bottom-sheet design contract and the `form={formId}` external-submit mechanics are owned by [`.claude/rules/web-theme.md`](../../.claude/rules/web-theme.md) and [`.claude/rules/web-ui.md`](../../.claude/rules/web-ui.md). Three traps beyond the rules:

- **Form-id collision**: submission resolves by document-wide id, so two forms that can coexist (or are both submitted via an external `form=` button) must never share an id — a copy-pasted constant silently submits the wrong form. Mint a distinct id per new `FormSheet` body.
- **`FormSheet` × Radix Tabs**: Radix unmounts inactive tab panels, so a `<form id={formId}>` inside one needs `forceMount` (re-hidden via `data-[state=inactive]:hidden`) or the external Save button resolves nothing and saving **silently fails**. The tabs are controlled so an invalid submit can pull the user back to the tab showing the validation errors.
- **Pending state is required**: TanStack Form does not block re-entry — `handleSubmit` only refuses a submission while `canSubmit` is false after the first attempt — so a second tap on Save runs validation and `onSubmit` again. `FormSheet` therefore takes `isLoading` as a required prop (`false` for a form without async work), and the form's `onSubmit` awaits the request so `isSubmitting` covers it. `isSaveDisabled` is only for guards other than pending (SA2-523, SA2-524).
- **A ✓ that submits nothing**: a sheet whose confirm only applies a choice (the tag picker's Done, Manage tags, Reorder tags) passes `onConfirm` instead of `formId`; the button is then `type="button"`.

## Shared UI primitives: traps and contracts

### `Field` — `isValidElement`, never `Children.toArray` (focus-loss trap)

[`field.tsx`](../../apps/web/src/shared/components/ui/field/field.tsx) injects `aria-invalid` onto its single input-like child when `error` is set. It deliberately uses `isValidElement` directly on `children` rather than `Children.toArray`: the latter **auto-assigns synthetic keys**, which makes the wrapped input unmount/remount whenever the error flips — dropping focus and DOM state mid-typing. Do not "simplify" this to `Children.toArray`/`Children.only`.

### `Drawer` — vaul's keyboard handling is off

[`drawer.tsx`](../../apps/web/src/shared/components/ui/drawer/drawer.tsx) defaults vaul's `repositionInputs` to `false`. With it on, vaul watches `visualViewport` resizes while an input is focused and writes an inline `height` and `bottom` onto the sheet, then restores them when it decides the keyboard has closed. On Android with Gboard that detection missed the close, and the sheet stayed shrunk after the keyboard went away; that is the device the change was made on. Android needs no help from vaul: the viewport meta in `index.html` sets `interactive-widget=resizes-content`, so the keyboard shrinks the layout viewport itself and the `position: fixed` sheet follows it. iOS Safari does not implement `interactive-widget`, so on an iPhone only Safari's own scrolling of the focused input keeps it visible; no iPhone check is recorded, and a field hidden behind the keyboard there should be fixed for iOS rather than by turning `repositionInputs` back on for every platform. [`drawer.test.tsx`](../../apps/web/src/shared/components/ui/drawer/drawer.test.tsx) renders the real vaul sheet, focuses an input and fires a keyboard-sized `visualViewport` resize, and expects no inline size on the sheet.

## Tag parts (`features/tags`)

[`TagsField`](../../apps/web/src/features/tags/components/tags-field/tags-field.tsx) is the one tag control for entry, tournament, hand and player tags (`kind`), with the picker, Manage tags, the tag form and reordering behind it. The feature depends on nothing; a screen that uses it declares `→ tags` in `FEATURE_DEPENDENCIES`.

- **The picker edits a draft.** Checks change the picker's own selection; Done writes it to the field in list order, and Cancel or closing drops it. Creating a tag (`Create “…”` or New tag) selects it in the draft.
- **A removed tag leaves the selection.** Deleting a tag in Manage tags, or undoing its creation, drops its id from the draft and from the field's value at once, because saving an owner with a deleted tag id is rejected as FORBIDDEN.
- **Names compare without case.** Search, the hidden `Create “…”` row on an exact match, and the duplicate check before sending all trim and ignore case, like the server's unique index; the server's CONFLICT shows the same "A tag with this name already exists".
- **Writes refresh the owners.** Create refreshes the tag list; update, delete and reorder also refresh the owner queries (`entry`, `tournament`, `hand`, `player`), which embed tag names and order.

## List and mutation wiring

Optimistic-update mechanics go through the helpers mandated by [`.claude/rules/web-data-fetching.md`](../../.claude/rules/web-data-fetching.md). Two cross-cutting traps beyond the rule:

- **`fetchNextPage` needs a zero-arg wrapper** (a raw click handler passes the event as `FetchNextPageOptions`), guarded to no-op when there is no next page or while a page is in flight.
- **Optimistic re-sort must exactly replicate the server's `ORDER BY`.** Favorite toggles must replicate `ORDER BY is_favorite DESC, created_at ASC` so a newly-favorited row interleaves chronologically among existing favorites instead of jumping to the top. If the server ordering changes, client comparators must change in the same task.

## Location and maps

The server's [`location` router](../../packages/api/src/routers/location.ts) resolves Google Maps links and searches places. A room location picker is not yet implemented in `apps/web`.

- **SSRF bound.** Links require HTTPS, no URL credentials and no nondefault port. Only the exact short-link hosts `maps.app.goo.gl` and `goo.gl` are fetched. Redirects are followed manually, with each destination checked against the allowlist, a five-hop limit and a ten-second fetch timeout; full Google URLs are parsed without fetching them. This is the sanctioned exception to the server-side user-supplied URL rule in [`.claude/rules/api-security.md`](../../.claude/rules/api-security.md).
- **Host matching.** The server accepts `google.com`, `google.<two-letter ccTLD>`, and `google.co.<ccTLD>` or `google.com.<ccTLD>`, including subdomains, as well as the two short-link hosts. It rejects lookalikes such as `evil-google.com` and `google.evil.com`. A future client-side precheck must match the server.
- **Paired coordinates:** latitude and longitude must be supplied or cleared together; the room router validates the pair. Future web forms must preserve the same contract.
- **API cost and response bounds:** place-name search uses Google Places API (New) Text Search; its request omits credentials, uses manual redirects and a ten-second timeout, and limits the response body to 1,000,000 bytes. It asks the provider for five results (`pageSize`), the most the procedure returns. Future web controls should trigger it with an explicit search action, not per keystroke.
- **Japanese locale by design:** the request fixes `languageCode: "ja"` and `regionCode: "JP"`, as in v3.5.2, because the app's users search Japanese card rooms and know them by their Japanese names and addresses. `regionCode` sets region-specific display, not a filter, so venues abroad are still found. This is place data, not UI copy, so the English-only UI rule does not apply; deriving the locale per user would need a new setting and is not planned (SA2-530).

## User-chosen icons (`TablerIcon`, `IconPicker`)

SA2-452. Items the user names (categories first) carry an optional Tabler icon name. The name is drawn from the Tabler webfont rather than `@tabler/icons-react`, because importing all ~5,200 React components to resolve a stored string would put every icon in the bundle.

- **Data.** [`vite-plugin-tabler-icons.ts`](../../apps/web/src/plugins/vite-plugin-tabler-icons.ts) reads `@tabler/icons/icons.json` and the webfont CSS at build time and serves two virtual modules: `virtual:tabler-icons/glyphs` (outline names, code points, and the 48 unicode-range subsets of the font) and `virtual:tabler-icons/tags` (tags plus category per name). Both are dynamic imports in [`icon-data.ts`](../../apps/web/src/shared/lib/tabler-icons/icon-data.ts): measured with 3.50.0, the glyph map is ~34 KB and the tag data ~90 KB gzip, so neither is on the first load. Filled variants are not offered.
- **Font.** The official CSS (240 KB, one class per icon) is not used. The subsets are registered with the `FontFace` API under a private family, so a browser fetches only the subsets the visible glyphs need (~10–40 KB each instead of the 500 KB single file). A glyph stays `visibility: hidden` until `document.fonts.load` resolves for its character, so a private-use code point never shows as a fallback box; `font-display` is `swap` rather than `block`, which would hide it for up to 3 s and then show the box anyway. Font files are runtime-cached by the service worker (`tabler-icons` cache), like Noto Sans JP; the two data chunks are ordinary JS chunks and are precached.
- **Unknown names.** A stored name missing from the font renders as no icon (`TablerIcon` draws its `fallback`; `IconPicker` shows None), so a font upgrade that drops a name degrades instead of breaking.
- **Search and suggestion.** [`icon-search.ts`](../../apps/web/src/shared/lib/tabler-icons/icon-search.ts) scores each query word against the name (exact > name word > partial) and the Tabler tags plus the curated keywords of `ICON_PICKER_ICONS`; every word must match, and ties prefer the curated set, then shorter names. `suggestIconFromWords` uses only whole-word matches (singular/plural folded, stop words dropped) and the best total, so "Rake" → `percentage` but "Rakeback" or Japanese names suggest nothing. The picker search covers every icon; there are no synonyms beyond Tabler's tags and the curated keywords.
- **Suggestion timing.** `useIconSuggestion` runs on the name field's blur, not on each keystroke, so partial words never flash an icon. An icon it filled stays replaceable by a later rename (or cleared when the new name has no match) until the user picks anything; a result that arrives after the user picked, after a newer blur, or after the name changed is dropped.
- **LLM fallback (SA2-453).** When the rules find nothing for a non-empty name, the hook calls `aiExtract.suggestIconKeywords` once for that blur and runs the returned English keywords, most fitting first, through the same whole-word match. Nothing is shown while it runs, and a failure or the 10 s timeout leaves the icon unchanged; saving never waits for it. Keywords are cached per name in memory for the page's lifetime, so blurring the same name again does not call the model again. The server side is described in [`ai-extraction.md`](ai-extraction.md#icon-keywords).

## Number and date formatting

Formatter imperatives are mandated by [`.claude/rules/datetime-and-numbers.md`](../../.claude/rules/datetime-and-numbers.md). Date-only values such as `playedOn` and `localDate` are calendar text, never UTC or local instants. For actual instants, [`apps/web/src/utils/format-number.ts`](../../apps/web/src/utils/format-number.ts) provides UTC and local date formatters; select the appropriate time basis.

## Update-notes auto-open

The update-notes sheet auto-opens when a latest release exists and the loaded full viewed set does not contain it ([`should-auto-open-update-notes.ts`](../../apps/web/src/features/update-notes/utils/should-auto-open-update-notes.ts)); an unresolved viewed set does not trigger it. `C-UPDATE-NOTES-AUTO-OPEN` Auto-open records the latest release as viewed so the sheet surfaces once per release.

- **Viewed means shown.** A release is recorded as viewed when the user expands it, or when auto-open shows it: auto-open opens the sheet with the latest release already expanded and then records it, so the sheet surfaces once per release ([`use-update-notes-sheet.tsx`](../../apps/web/src/features/update-notes/components/update-notes-sheet/use-update-notes-sheet.tsx)).
- **New is fixed when the sheet opens.** The sheet takes the viewed set at the moment it opens and badges every release outside it as New, so the release that triggered auto-open carries the badge even though opening it records it. Expanding a release records it but keeps its badge until the sheet is opened again.
- **The About row's New badge** (Settings) shows once the viewed list has loaded and some release has not been viewed — the same condition under which the sheet would show a New row. It never shows while the list is loading or after it failed to load.
