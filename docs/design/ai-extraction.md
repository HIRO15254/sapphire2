# AI Extraction

Historical context is preserved in the [archive](../archive/ai-extraction-history.md).

This document covers the protected `aiExtractRouter` procedures in [`packages/api/src/routers/ai-extract.ts`](../../packages/api/src/routers/ai-extract.ts): `extractTournamentData` extracts tournament details, and `extractTablePlayers` extracts seated players. Both accept one to five base64-encoded JPEG, PNG, GIF, or WebP images within the [input size limits](#input-size-limits); URL sources are rejected. Both require `OPENAI_API_KEY` in the request context.

Both procedures build the OpenAI client through `createExtractionClient` and pass each call `extractionDeadline()`: a 180-second deadline for the whole call, retries included, and one automatic retry inside it. The SDK default (600 seconds, two retries) could hold one request and its paid provider calls for about 30 minutes. 180 seconds is sized to leave room for a full `EXTRACTION_MAX_OUTPUT_TOKENS` generation including reasoning. The SDK retries a timed-out attempt like a 429/5xx and offers no option to exempt timeouts, but it never retries after the caller's `signal` aborts, so the deadline is that signal (`AbortSignal.timeout`) rather than the per-attempt `timeout` alone. The single retry therefore absorbs only a transient 429/5xx that leaves time before the deadline; a timeout is not retried, starts no second paid generation, and surfaces as an error the user may retry (SA2-530).

## Input size limits

SA2-520; the values were decided in SA2-203. A request holds each image several times at once — the request text, the parsed JSON string, the `data:` URL that `buildInput` builds and the serialized provider request — inside a Worker isolate of 128 MB. Without a cap, a few tens of megabytes of base64 could exhaust the isolate, or reach the provider only to be refused there after the full upload.

- **Per image and per call.** `SourceSchema.data` accepts at most 10,000,000 base64 characters (`MAX_IMAGE_SOURCE_LENGTH`), and the `sources` of one call at most 25,000,000 together (`MAX_IMAGE_SOURCES_TOTAL_LENGTH`, a `refine` on the shared `SourcesSchema`). Both count base64 characters, not decoded bytes: 10,000,000 characters decode to 7.5 MB. The values fit both the OpenAI and the Claude request limits, so a change of provider does not need new values. A violation is `BAD_REQUEST` with an English message naming the limit, before any provider call.
- **Every tRPC request body.** Hono's `bodyLimit` on `/trpc/*` in [`apps/server/src/worker.ts`](../../apps/server/src/worker.ts) refuses a body above `TRPC_MAX_BODY_BYTES` before tRPC parses it — by `Content-Length` when present, otherwise while streaming. It answers `413` with a tRPC error envelope (`PAYLOAD_TOO_LARGE`, `Request body exceeds … bytes`), and `httpBatchLink` hands that error to every call of the batch. The limit is the image total plus 1,000,000 bytes for the JSON envelope and calls batched alongside, so the largest call the schema accepts always fits through. It covers every procedure, including ones added later; the procedure schemas still bound their own fields. `/mcp` is outside `/trpc/*`, and `aiExtract` is excluded from MCP.
- **One home.** The three values live in [`packages/api/src/lib/request-limits.ts`](../../packages/api/src/lib/request-limits.ts), which imports nothing, so the body limit stays derived from the image total and a future upload screen can reuse the values for its pre-send check.
- **Client side (not built yet).** No screen uploads images yet, so today the API limits above are the only check. The rebuilt rule-extraction (SA2-414) and seat-scan (SA2-412) screens will shrink each image to a 2048 px long edge before encoding it, as decided in SA2-203, and check the encoded result against the values in `request-limits.ts` before sending. The check runs after resizing because a 2048 px PNG can still exceed the per-image limit.

## Model registry (`AI_MODELS`)

The imperatives around model IDs — single home in `models.ts`, no runtime "latest" resolution, `max_output_tokens` must include the reasoning budget, upgrade checklist — live in [`.claude/rules/ai-models.md`](../../.claude/rules/ai-models.md). This section records only the registry contents and how the rule is enforced.

Enforcement is deliberately split across three mechanisms, which is why [`models.test.ts`](../../packages/api/src/ai/__tests__/models.test.ts) asserts only `EXTRACTION_MAX_OUTPUT_TOKENS`:

- That every `AI_MODELS` entry is `LATEST_MODEL` is guaranteed **at the type level** by `satisfies Record<string, typeof LATEST_MODEL>` in `models.ts`.
- That call sites never hard-code `gpt-*` literals is guaranteed by [`scripts/check-rules.ts`](../../scripts/check-rules.ts) — the OpenAI SDK's model type is a loose union including `string & {}`, so the type checker alone catches neither typos nor stale model IDs.
- The one plain runtime value left, `EXTRACTION_MAX_OUTPUT_TOKENS` (currently 8192), is covered by the test.

`EXTRACTION_MAX_OUTPUT_TOKENS` is the output cap for both extraction requests. `C-AI-OUTPUT-BUDGET` It is sized well above the realistic output size because `max_output_tokens` bounds reasoning **plus** response text, and only generated tokens are billed — headroom is free, while a tight cap turns into the truncation failure below.

`LATEST_MODEL` pins `gpt-5.6-luna` rather than resolving a model alias at runtime. Both extraction procedures use that pin.

## Structured output and application contracts

Both procedures call `client.responses.parse()` with `text.format: zodTextFormat(...)`. The tournament wire schema uses nullable fields for values the model cannot find; its descriptions instruct the model not to invent them. After parsing, `withoutNulls` recursively removes null-valued object properties and `ExtractedTournamentDataSchema.safeParse` validates the result. Top-level tournament fields are optional, including the chip-purchase and blind-level arrays; nested chip purchases require name, cost and chips, while blind levels require `isBreak` and allow optional nullable blind and duration values.

Table-player extraction instead uses `TABLE_PLAYERS_OUTPUT_SCHEMA` directly: each returned seat has a bounded seat number, nonempty name and nullable `isHero`. It keeps the first occurrence of each seat number. The only supported source app is `dmm_waitinglist`; its [prompt](../../packages/api/src/routers/ai-extract-sources.ts) specifies numbering, readable names and hero detection.

The wire schemas' `.describe()` strings are prompt data. Zod parsing also checks numeric bounds and other constraints. The tournament contract is validated again after null removal to guard against drift between the wire and application schemas.

## Truncation failure model

**Both procedures run `assertNotTruncated(response)` before consuming `output_parsed`** and, for tournament data, before validating the app contract. The SDK parses the structured response inside `responses.parse()`, so a parsing error can occur before this status check.

Why this ordering is load-bearing:

- **Truncation is a realistic failure path.** Reasoning shares `max_output_tokens` with the response text, so exhausting the budget cuts structured output mid-stream.
- **The guard buys attribution, not rescue.** The SDK parses only a `status: "completed"` response (`shouldParse` in `openai/lib/ResponsesParser`), so `output_parsed` is already null whenever the turn was cut short. Dropping the guard would not leak a half-filled object; it would report every incomplete response as `AI did not return structured data`, which sends the reader at the prompt when the real remedy is the token budget (`max_output_tokens`) or a provider-side stop (`content_filter`, `steered`).
- **The tournament contract cannot tell the two apart on its own.** Every top-level field of `ExtractedTournamentDataSchema` is optional, so `{}` is valid. Checking status preserves the distinction between finding nothing and an incomplete response.

Because the wire schema is enforced inside the SDK (`zodTextFormat` installs `schema.parse` as `$parseRaw`), an off-schema response throws a `ZodError` out of `responses.parse()` rather than returning a bad value. `parseStructuredResponse` converts that — and a malformed-JSON `SyntaxError` — into the same `Failed to parse AI response`, so raw Zod text never reaches the client. The router's own `safeParse` against the app contract then stays as **drift protection**: it is what fires if the wire schema and `ExtractedTournamentDataSchema` are ever edited out of step.

Regression coverage: [`packages/api/src/__tests__/ai-extract-truncation.test.ts`](../../packages/api/src/__tests__/ai-extract-truncation.test.ts).

### Truncation vs. incomplete vs. missing structured output

These have different causes and different remedies, so they are reported as **separate errors**:

| Failure | Error | Remedy direction |
|---|---|---|
| `incomplete_details.reason === "max_output_tokens"` | `AI response was truncated (max_output_tokens reached)` | Budget: raise `EXTRACTION_MAX_OUTPUT_TOKENS` / shrink input. |
| `status === "incomplete"` for any other reason (`content_filter`, `steered`) | `AI response was incomplete` | The response was cut off by a provider-side policy, not by the budget. |
| Null `output_parsed` with a completed status | `AI did not return structured data` (`missingStructuredOutputError`) | Model/prompt behavior, not budget. |

Collapsing them into one error would hide which knob to turn.

## Paid API rate limit

SA2-465. Every procedure that bills an external provider — the three `aiExtract` procedures (OpenAI) and `location.search` / `location.resolveLink` (Google Places and outbound Maps fetches) — is built on `paidProcedure` ([`packages/api/src/index.ts`](../../packages/api/src/index.ts)), not `protectedProcedure`. Before the handler runs it asks the `PAID_API_RATE_LIMITER` binding (a Cloudflare Workers Rate Limiting binding declared in [`apps/server/wrangler.toml`](../../apps/server/wrangler.toml)) with the caller's user id as the key, and rejects with `TOO_MANY_REQUESTS` when the user is over the limit. The limit is shared by all paid procedures: 10 calls per user per 60 seconds. Each call of a tRPC batch passes the middleware separately, so batching does not bypass it.

- **Fail closed.** When the binding is absent (for example a Worker started without the wrangler config, as in the E2E Miniflare harness) every paid procedure throws `INTERNAL_SERVER_ERROR`, so a missing binding cannot silently remove the limit. `wrangler dev` simulates the binding locally.
- **What it does not bound.** The Workers binding counts per location and only over 10 or 60 second windows, so it caps burst rate per account, not daily spend, and self-registered accounts each get their own allowance. The spend backstop is the provider-side budget: a monthly hard budget on the OpenAI project and a daily quota on the Google Maps key, set in those consoles. An in-app per-user daily quota would need a D1 counter table and is tracked in SA2-680. The size of each call is bounded separately by the [input size limits](#input-size-limits).
- **Guard.** `scripts/check-rules.ts` rejects any file under `packages/api/src` (tests excluded) that reaches a paid provider (`new OpenAI(`, `ctx.openaiApiKey`, `ctx.googleMapsApiKey`, the Places URL) and still names `protectedProcedure` or `publicProcedure`.

## Web integration

The current web application has no `aiExtract` consumer. The former tournament form's merge behavior is described as history in the [archive](../archive/ai-extraction-history.md), not as a current implementation.

## Icon keywords

SA2-453. `aiExtract.suggestIconKeywords` turns a name a user typed (any language) into 3–5 lowercase English words that `useIconSuggestion` feeds into the icon tag search ([web-platform.md](web-platform.md#user-chosen-icons-tablericon-iconpicker)). The model never sees the icon list: the ~5,200 names would cost about 20k input tokens per call, while the name alone is a few dozen.

- The name is the user message, serialized as JSON data; the instructions live in `instructions` and tell the model to treat the name only as something to describe.
- The wire schema is `{ keywords: string[] }`. The router lowercases the words, splits multi-word entries, keeps only `^[a-z][a-z0-9-]{0,29}$`, removes duplicates and caps the list at five, so the output can only ever be search words.
- The client uses `maxRetries: 0` and a 10 s timeout, and `ICON_KEYWORDS_MAX_OUTPUT_TOKENS` (2048) leaves room for reasoning. The web hook swallows every failure: a missing suggestion is not an error.
- It is excluded from MCP: an MCP client is itself an LLM and can choose an icon name directly.
- There is no per-user call limit yet. Calls happen only on a name field's blur when the rules found nothing and the icon is still unset, and results are cached per name in the browser session.
