# Automated PR Review

The automated reviewer uses a single lean context with `claude-opus-5-5`, high effort and a limit of 80 turns. Subagents and Fast mode are disabled. The model is a cost decision by the owner (SA2-691): the reviewer's detection was measured on `claude-fable-5-2` only and has not been measured on Opus. The reviewer compares the changes against the linked Linear issue, including later decisions in its comments; missing or contradicted requirements go through the same verification as other findings.

The base-branch [`scripts/review-issue-context.ts`](../../scripts/review-issue-context.ts) obtains the issue from `feature/sa2-<n>` and passes it to the reviewer. Lookup failure does not stop the review and is reported in the summary. The jobs that hold `LINEAR_API_KEY` (`issue`, `file findings` and `outcome`) check out the base branch and never install or run PR code; the `review` job, which does, holds no Linear key ([workflow secrets](testing-and-tooling.md#workflow-secrets)).

The author-side rules are in [`AGENTS.md`](../../AGENTS.md); historical review-loop measurements and the lean evaluation are in the [review history](../archive/pr-review-history.md) and [evaluation](../archive/pr-review-lean-evaluation.md).

## Mechanics

**Gate job** — a pure decision in `scripts/review-gate.ts` (`decideReview`), fed by a shell step that collects the event, draft flag, head/dev tree ids, the state comment, and the files changed since the last reviewed sha. The job checks out the base branch and fetches the PR head only as git objects, so the PR's copy of the script never runs. Decisions, in order:

1. `labeled` with the `re-review` label → always run (draft included, cap ignored); any other label → skip. The review job removes the label before waiting for CI so the next push does not re-fire; if a push cancels that run, re-add the label. The label must exist in the repository (create it once from the labels page).
2. draft → skip.
3. `release/*` whose `HEAD^{tree}` equals `origin/dev^{tree}` → skip. A release branch with a hotfix on top has a different tree and is reviewed normally.
4. head sha already reviewed → skip (covers `reopened` / `ready_for_review` after a review).
5. automatic round count ≥ `MAX_AUTO_ROUNDS` (4) → skip; the state comment tells the author to use the label.
6. no state → full round 1.
7. push touching only `*.md` files → skip (docs-only pushes produced only wording rounds).
8. otherwise incremental round N+1 from the last reviewed sha.

**State comment** — one PR comment by `github-actions[bot]` starting with `<!-- pre-merge-review:state {"rounds":N,"lastSha":"…"} -->` is updated after every successful round; a comment with the same marker by anyone else is ignored. Deleting it or corrupting its payload resets the PR to round 1. A round counts only when this run's tracking comment by `claude[bot]` ends with the summary trailer. A run without one receives a `<!-- pre-merge-review:truncated -->` notice identifying its result subtype; the notice is removed once a round completes. A workflow-file change can prevent the action from producing an execution log; this is reported in the step summary without consuming a round.

**CI wait** — the review job polls the `ci` check run on the head for up to 30 minutes and runs Claude only on `success`. A red head is skipped and reported in the step summary. A new push cancels a waiting run through the concurrency group.

**Thread resolution permissions** — GitHub's `resolveReviewThread` mutation requires `contents: write` in addition to `pull-requests: write`. Resolution runs in a separate job with these permissions, without checkout, dependency installation, or reviewer execution; the job executing PR code retains `contents: read`. Only a successful review with a published summary on a same-repository PR can start resolution. The trailer is passed through an environment variable and matched against unresolved Claude threads by path and original line. Fetch and mutation failures have distinct diagnostics and remain non-blocking. The outcome job waits for resolution before counting unresolved threads.

**Reviewer** — [`.claude/skills/pr-review/SKILL.md`](../../.claude/skills/pr-review/SKILL.md) routes every PR to the lean reviewer, which explores, refutes and verifies in one context. The workflow passes `full` or `incremental`, the diff range, the round number, `--post`, and the linked Linear issue. A local `/pr-review full` does not post and reads the issue through the Linear MCP. The diff is also checked against the issue's requirement ledger. Only confirmed `important` findings are posted inline; nits, pre-existing and unverified findings go to the summary. The summary ends with a one-line JSON trailer in a fenced `pr-review` block; it is visible because the action strips HTML comments from the tracking comment.

The reviewer runs with an explicit tool allowlist and without `gh api`; untrusted diff content cannot use that command to write to the PR. Thread resolution is performed separately from the machine-readable trailer.

**Hooks** — the review session runs with `disableAllHooks` so the repo's Stop hook (`bun x ultracite fix && bun run test:unit --changed HEAD && bun x ultracite check && bun scripts/check-rules.ts`) does not fire at the end of a review; it exists for authoring sessions.

## Outcome job: Linear status and auto-merge

The `outcome` job of `pre-merge-review.yml` runs after `review`, from the base branch's copy of [`scripts/review-outcome.ts`](../../scripts/review-outcome.ts). It needs `LINEAR_API_KEY`; without it the job only warns.

**Trusted inputs** — the `review` job runs PR code: its install scripts and the tests the reviewer runs. Apart from the `ci` state, read before the install, and the outcome of the action's step, nothing that job computes decides a round or a merge. Every `scripts/review-*.ts` runs in a job that checks out only the base branch and installs nothing, and the round, the trailer and the published flag come only from such jobs: `gate` reads the state comment, and `review result` reads the trailer from this run's tracking comment through the API. Both accept only comments by the bot that writes them (`github-actions[bot]` for the state, `claude[bot]` for the tracking comment). The execution log is used only for the wording of the incomplete-review notice. `C-REVIEW-TRUSTED-INPUT`

The residual risk is that the `review` job still holds tokens that PR code can reach: the `github.token` that checkout persists in `.git/config` and the tokens in the action's environment. Deliberately written PR code can therefore post a comment as either bot (SA2-752). A PR that edits the workflow file itself is a human merge anyway.

**Status** (moves only from AI Review or In Progress, so a human's Needs Input / Human Review is never overwritten): red `ci` → In Progress; approve with no important finding → Ready to Merge; anything else → In Progress, or Needs Input (plus a Linear comment) once the round reached `MAX_AUTO_ROUNDS`. A timed-out CI wait or a review that never published changes nothing.

**Auto-merge** happens only when every condition holds, and merges with `merge_method: merge` guarded by the reviewed head sha, then dispatches `dev-deploy.yml` and `preview-cleanup.yml` with the PR number (a `GITHUB_TOKEN` merge triggers neither the `push` nor the `pull_request: closed` event) and sets Done:

- the issue is found from the branch name (`feature/sa2-NNN`; a title naming another `SA2-` id rejects it) and, read from the Linear API, carries exactly one `level` label, `auto-merge`, and is not closed. The PR's own labels are never read.
- same-repo PR, not draft, base `dev`; the approve came from an automatic round (not the `re-review` label, round ≤ 4) with zero `unverified` findings; the reviewed sha is still the PR head; no unresolved review thread (any author, so a nit the reviewer posted inline also sends the PR to a human).
- no changed file (or rename source) matches `packages/db/src/migrations/**`, `packages/auth/**`, `apps/server/wrangler.toml`, `.github/**`, `.claude/**`, `AGENTS.md`, `CLAUDE.md`, `.gemini/**`, `.husky/**` or `scripts/review-*.ts`, which hold migrations, auth, deploy config, agent instructions or the gate itself.

A blocked auto-merge still moves the issue to Ready to Merge and leaves a Linear comment with the reasons. The residual risk is that the issue lookup trusts the branch name: an agent could name its branch after another issue that has `auto-merge`, which the title check and the closed-state check only narrow. This guards against mistakes, not against an agent with push access that edits workflows.
