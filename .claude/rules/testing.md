---
paths:
  - "apps/**"
  - "packages/**"
  - "scripts/**"
  - "e2e/**"
  - "testing/**"
  - "patches/**"
  - "vitest*.ts"
  - "playwright*.ts"
  - "package.json"
  - ".github/workflows/**"
  - ".husky/**"
  - ".claude/settings.json"
---

# Test Design and Maintenance

Blanket coverage of every branch and boundary value increased tests of declarations and mocks while hiding gaps in real authentication, SQL, and concurrency. Prioritize verifying required behavior and detecting important failures over test volume.

## Choose Tests Based on the Change

| Change | Required verification |
|---|---|
| Bug fix | Reproduce the bug and confirm that the test fails because the behavior differs from the expectation before fixing it. Type, import, and environment errors are not evidence of red |
| Added or changed behavior | Define requirements, success criteria, important failures, and meaningful input boundaries first. Add a permanent test only for the contracts that pass [Admitting a New Test](#admitting-a-new-test), at the layer that verifies them most directly; prove the rest with a throwaway run |
| Refactoring that preserves behavior | Use existing tests. Add only missing contract protection. Do not deliberately break the implementation merely to manufacture a red result |
| Copy, styling, or type-only changes | No additional tests are needed when types, lint, visual inspection, and existing tests are sufficient. Verify the behavior if accessibility or input semantics change |
| Test consolidation or deletion | Check the protected contract, replacement verification, and remaining risks. Tests of a shape listed under [Admitting a New Test](#admitting-a-new-test) need only a one-line rationale |
| Test infrastructure, configuration, or migrations | In addition to running related tests, verify runner discovery, isolation, shutdown on failure, and preservation of diagnostic artifacts |

Derive expectations from requirements, public contracts, invariants, and known failures. AI must not copy the current implementation's output into expected values or duplicate its calculations in tests. When recording existing behavior whose intent is unclear, explicitly identify it as a characterization test and state which specifications remain unresolved. Review expectations for important monetary values and authorization, and changes that reduce protection, independently of the implementation.

Select success cases and failure or boundary cases that produce distinct business outcomes. There is no need to pass `null` / `undefined` / `NaN` / `Infinity` to every function. Do not omit reachable scenarios involving runtime validation of external inputs, authentication and ownership, monetary calculations, calendar-date and timestamp boundaries, partial failures, or concurrency. Use coverage to find untested areas; do not target 100% overall coverage or a deletion percentage.

## Admitting a New Test

Default to no new test. Adding was free while deleting needed a recorded replacement, so low-value tests only accumulated: SA2-331 removed two of the three tests it had added and 18 from `review-gate.test.ts`. Add a permanent test only when you can name in one sentence the plausible regression it catches and what a user, client, or operator would lose. If you cannot, verify with a throwaway run and report it.

These shapes are not worth a permanent test, even for new code:

- Exact wording of rendered or logged text, unless a machine parses it (a marker, a trailer, an output key).
- Parameter values the configuration never uses, such as a cap of 0 or 1 when the cap is 2.
- A function that only forwards to or wraps another tested function.
- Configuration or workflow YAML assertions that restate the file, unless they guard a permission or secret boundary.
- A second case on a code path an existing case already exercises, including an empty input that takes the same branch as a missing one.
- Sort order, formatting, or truncation whose breakage only degrades diagnostics or agent context.

## Contract IDs

The November 2026 review found 29 calculation, rejection, and branching rules written in `docs/design/` that no test would catch breaking (SA2-602). Contract IDs tie such a rule to the test that verifies it, so the protection cannot be dropped silently.

- When you add or change a calculation, rejection, or branching rule in `docs/design/`, give it a contract ID: an inline code span `C-<AREA>-<NAME>` in uppercase, such as `C-STATS-EV-MODES`, right after the sentence, bullet, or table cell it names. Declare each ID once and keep it when the wording changes.
- Cite the ID in the title of the test that verifies the rule (`test`, `it`, or `describe`, including `.each` / `.for` tables). A title does not count when its test cannot run — skipped, todo or expected to fail by its own modifier, an enclosing `describe`, its options or a Playwright `test.skip(...)` annotation — and neither does an ID elsewhere in the file. An existing test that already verifies the rule only gains the ID in its title; the ID does not by itself admit a new test.
- `bun run check:rules` rejects a declared ID that no title cites, a title that cites an undeclared ID, and an ID declared twice.
- `UNTESTED_CONTRACTS` in [`scripts/contract-ids.ts`](../../scripts/contract-ids.ts) lists the review's contracts whose test is still missing or incomplete, each with the issue that adds it. The list only shrinks: never add an entry; a new ID arrives with its test. When a title starts citing a listed ID, delete the entry in the same change — check:rules fails until you do.

Mechanics: [testing and tooling](../../docs/design/testing-and-tooling.md#contract-ids).

## Verification Layers and Mock Boundaries

| Layer | Primary protection | Real implementations to exercise |
|---|---|---|
| Static checks | Type consistency, prohibited APIs, design constraints | TypeScript, Ultracite, and `scripts/check-rules.ts`. Do not duplicate the same constraints in tests |
| Unit / hook | Calculations, transformations, input schemas, independent state transitions | The function or hook under test. Control boundaries such as time, randomness, and network access as needed |
| UI integration | Input → validation → submission → display, input preservation on failure, cache updates | Real components, hooks, forms, and QueryClient. Control responses at the network boundary |
| API / DB integration | Ownership, JOINs, filtering, pagination, persistence, atomicity | Real callers, schemas, Drizzle, and a test-only D1 database. Read back persisted state as well as checking responses |
| Migration | Full migration history, data transformations, UNIQUE/FK/cascade, recovery | Real migrations and SQLite. Supplement Workers/D1-specific contracts with D1 verification |
| HTTP / MCP / E2E | Cookies/tokens, routing, serialization, reloads, account switching | Real authentication, Worker, DB, and required browser features. Control only external services such as IdPs and LLMs at their boundaries |

Do not repeat every case of the same contract across multiple layers. Separating UI logic into hooks is an implementation design rule, not a requirement to test every hook and component separately with mocks. Verify independent state machines through hooks and screen integration through actual user interactions.

Do not mock the subject under test. When mocking a dependency, be able to explain what is excluded from verification. Mocking DB calls can help exercise branches but does not guarantee SQL authorization, JOIN behavior, or atomicity. Middleware counts and the existence of procedures are not evidence of authentication rejection either. Exercise unauthenticated requests, another user's IDs, and successful requests by the owner; do not count cases that fail only input validation as authentication verification.

When testing tRPC cache invalidation across query types, obtain keys from the real options proxy. Do not recreate the relationship between `queryKey`, `infiniteQueryKey`, and `pathKey` with handmade arrays: ordinary and infinite keys have different type discriminators, and fake prefixes can make a broken invalidation pass. Keep query responses controllable while observing invalidation or refetching of real QueryClient entries.

For UI tests, prioritize roles, labels, visible outcomes, and user interactions. Do not merely lock down CSS classes, decorative element counts, internal state, or props passed to mocked children. Exceptions apply only when these details are themselves product contracts. Assert side-effect counts and ordering when they are part of the contract, such as preventing duplicate saves or clearing the cache on logout.

Render the real Cryst primitives (`shared/components/ui/`) and vaul, and use `createTestQueryClient()` instead of a hand-made QueryClient. Fakes of these let suites stay green on props and call arguments while the real Drawer or TanStack Query behaved differently: a restore TanStack ignores, a dismissal the sheet never blocked (SA2-610). `scripts/check-rules.ts` rejects `vi.mock` of those modules or of `@tanstack/react-query`, and `as unknown as QueryClient`, in any test outside `MOCK_BOUNDARY_ALLOWLIST`. That list holds only files that predate the check: it fails on an entry that no longer fakes them, so remove the entry when you fix the file and never add one. In jsdom, wrap a sheet in `WithoutAnimations` from [`test-utils.tsx`](../../apps/web/src/__tests__/test-utils.tsx) so closed content unmounts as it does after the browser's exit animation.

## Asynchronous Behavior, State, and External Dependencies

- For concurrent updates, use deferred Promises or similar controls to keep multiple requests genuinely pending and produce the required success, failure, and response ordering. Do not call sequentially awaited requests a concurrency test.
- Hold refetching pending when testing rollback, and verify recovery immediately after failure. Do not let refetched results hide a missing rollback.
- Control time, randomness, and timers, and wait for completion conditions. Do not stabilize tests with fixed sleeps. Reset handlers, mocks, timers, and DB data between cases; do not confuse file isolation with case isolation.
- Create a QueryClient per case and control retries. Verify browser persistence isolation with real IndexedDB, and keep the same browser context when testing logout → reload → another user.
- Do not depend on external network availability. Use fixed fixtures and fail unknown application requests. Do not fake authentication or the entire caller in real HTTP success cases.
- Separate test databases, bindings, ports, and accounts from development and production resources. Isolate state between parallel workers and cases, and release resources on exit. Do not weaken product Cookie or CORS settings to make tests pass.

## Deciding When to Remove Existing Tests

For deletion or consolidation, record "contract protected by the old test → replacement test / existing check → remaining risks" in the PR or migration record. When a replacement is needed, add and verify it before deleting the old test. Tests of decorative structure without a product contract, exact duplicates, and the shapes listed under [Admitting a New Test](#admitting-a-new-test) need no new replacement if the rationale is explained.

Do not delete tests solely because they are long, use many mocks, or execute the same lines. Retain corresponding protection for known failures, profit and loss calculations, migrations, recovery from optimistic updates, and MCP coupling. For important replacements, verify defect detection by reproducing an old failure or introducing a limited intentional fault, and always revert temporary faults. A 100% overall mutation score is not required.

Do not modify, skip, exclude, or weaken assertions in tests to hide implementation failures. For a specification change, record why expectations change and distinguish it from cleanup that preserves behavior. Do not count tests that could not run due to the environment as successes. Remove unused mocks, fixtures, and helpers once they have no callers.

## Placement, Shared Helpers, and Execution

See the [human run guide](../../docs/testing-environment.ja.md) for commands and reference entrypoints, and [testing and tooling](../../docs/design/testing-and-tooling.md) for runner, fixture and CI mechanics.

Keep unit, hook, and component tests in `__tests__/foo.test.ts(x)` or `foo.test.tsx` within the component folder, following the existing convention. Register integration and E2E tests for discovery by their dedicated runners. When changing placement, check include/exclude settings and leave no undiscovered tests or unintended duplicate execution.

Reuse existing shared helpers, such as QueryClient creation in [`apps/web/src/__tests__/test-utils.tsx`](../../apps/web/src/__tests__/test-utils.tsx). Use only the necessary schema extraction and fixtures from the API's `test-utils.ts`; do not expand existing DB mocks into SQL emulators. Extract shared code when repetition appears, and do not create a generic DSL that obscures expectations and scenarios. `vi.hoisted` may be used for shared state across module mocks. Use the real `@tanstack/react-form` for form integration.

Run related scopes locally. Since `--changed` / `related` alone can miss SQL, configuration, and dynamic references, explicitly select targets for those changes. A new execution setup is complete only after it is registered in both package scripts and [`checks.yml`](../../.github/workflows/checks.yml). Every spec must run under its assigned runner; Vitest specs must use Node APIs (`node:sqlite`, not `bun:sqlite`). Preserve discovery checks for missing or duplicate assignments.

Do not overlap Playwright runs using the dedicated ports in one working directory. Reuse the E2E fixtures for real account registration and login, and preserve cleanup and failure artifacts. For local dependency patches, document the target version, rationale, regression tests, and removal conditions in `patches/README.md`, and verify reproducibility with `bun install --frozen-lockfile`.

For a PR, verify `bun run lint`, `bun run check-types`, `bun run check:rules`, and the relevant tests. CI must verify every registered runner target before deployment. Report tests that were not run, skipped, failed, or passed only after retries separately. Do not confuse file counts, declaration counts, and executed case counts after parameter expansion.

`.husky/pre-commit` runs lint-staged and `bun run test:unit --changed HEAD` when code changes are staged; D1 integration is left to CI. Keep Git-based changed-test selection rather than enumerating paths ([rationale](../../docs/design/testing-and-tooling.md)). Under Claude Code (`CLAUDECODE=1`) pre-commit is skipped because the Stop hook in `.claude/settings.json` runs formatting, changed tests, lint and `check:rules`; Codex and Gemini CLI commits use pre-commit. Neither replaces the full suite. Do not reimplement checks provided by runners, types or lint, or automatically delete "low-value tests" with regular expressions.
