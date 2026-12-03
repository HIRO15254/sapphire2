# Agent Workflow Setup

Historical context is preserved in the [archive](../archive/agent-workflow-history.md).

The semi-automated loop in [`AGENTS.md`](../../AGENTS.md) (Issue Tracking, PR Review Loop, Commits, Release Flow) depends on settings that live outside the repository: Linear, GitHub, and Orca. This doc records them and the reason for each, so the loop can be rebuilt or audited without replaying its setup history. The imperatives stay in `AGENTS.md`.

## The loop

1. A human accepts a Triage issue: sets the `level` label, type, priority, and estimate, and moves it to Todo.
2. The human creates an Orca workspace from the issue in Orca's Linear task list. The agent sets In Progress, works on a `feature/sa2-xxx` branch, opens a draft PR → Human Review, and keeps [pr-watch](#pr-watch) running so later PR events reach it.
3. The human reads the draft and marks it ready → AI Review. CI and [`pre-merge-review.yml`](../../.github/workflows/pre-merge-review.yml) run.
4. Review outcome → Ready to Merge (approve), In Progress (important findings or red CI), or Needs Input (four automatic rounds without approve). Set by the `outcome` job of `pre-merge-review.yml`; for an `auto-merge` issue an approve is merged by that job and the issue goes to Done.
5. The human merges into `dev` → Done. A release PR into `main` runs [`release.yml`](../../.github/workflows/release.yml), which moves the Done issues of the released PRs to Released.

## Linear (team Sapphire2)

- **Plan**: Plus. The Free plan caps non-archived issues, including completed and canceled issues.
- **Statuses** — the name says whose turn it is:

  | Type | Statuses |
  |---|---|
  | triage | Triage |
  | backlog | Backlog |
  | unstarted | Todo |
  | started | In Progress → Needs Input → Human Review → AI Review → Ready to Merge |
  | completed | Done (merged into `dev`), Released (shipped to `main`) |
  | canceled / duplicate | Canceled, Duplicate |

- **GitHub integration** (PR and commit linking only; GitHub Issues sync is disconnected and Issues are disabled on the repository): draft PR opened → Human Review; PR opened or marked ready → AI Review; review requested / review activity / ready for merge → no change; merged → Done. Review events are left unassigned because the automated verdict is a PR comment, not a GitHub review, so Linear cannot see an approve.
- **Estimates**: T-shirt sizes (XS 1, S 2, M 3, L 5, XL 8 through the API).
- **Labels**: groups `type` (Bug / Feature / Improvement / Chore, single choice) and `level` (`supervised` / `auto-fix` / `auto-merge`, set only by the human at Triage); `source` (`review` / `audit`, set on every issue a discovery run files; `prod-error` and `ui-patrol` are retired until a discovery source for them is built). `UI` and `development` are retired.
- **Branch name format** includes the issue title, so Linear's suggestion contains Japanese; agents rename to `feature/sa2-xxx` before the first push.

## GitHub (`HIRO15254/sapphire2`)

- **Rulesets** are applied from [`.github/rulesets/`](../../.github/rulesets/): `dev-protect` (PR required, required check `ci`) and `main-release-only` (PR required, required checks `pr-target-guard` and `ci`). Both also block deletion and force pushes, allow only the merge method, and have no bypass actors.
- **Merge settings**: merge commits only (squash and rebase disabled), `delete_branch_on_merge` on, auto-merge off.
- **Production environment**: the `db-migrate` job of [`production-deploy.yml`](../../.github/workflows/production-deploy.yml) runs in the environment `production`, which requires the owner as reviewer and does not let administrators bypass it, so nothing reaches production without the owner approving that run in Actions. The workflow starts only by dispatch: `release.yml` dispatches it for the new tag, and a redeploy is a manual dispatch. It has no `release: published` trigger, because a Release published with a user token would otherwise deploy before any approval.
- **No approving review is required.** Agents open PRs and push as the owner's account, and GitHub does not let an author approve their own PR, so a required approval would lock out the owner and the `outcome` job alike. With one account GitHub cannot tell an agent's merge from the owner's; the deny list in [`.claude/settings.json`](../../.claude/settings.json) only guards against mistakes.
- **Drift check.** These settings live on GitHub, not in the repository. After changing any of them, the owner runs `bun scripts/check-rulesets.ts` ([source](../../scripts/check-rulesets.ts)): it compares each file in `.github/rulesets/` with the live ruleset of that name (keys GitHub adds by itself are ignored), the merge settings above, and the `production` environment's reviewer and admin bypass, and exits 1 listing every difference. It is not scheduled, because whether `GITHUB_TOKEN` may read rulesets and environment protection is unverified.
- **Secrets** are registered by the user directly. The agent loop uses two: `CLAUDE_CODE_OAUTH_TOKEN` (`claude.yml`, `pre-merge-review.yml`, release notes in `release.yml`) and `LINEAR_API_KEY` (the Released step of `release.yml`, and the `issue`, `file findings` and `outcome` jobs of `pre-merge-review.yml`, which check out the base branch). Without `LINEAR_API_KEY` the Released step only warns. The deploy and app secrets the other workflows read (Cloudflare, auth and OAuth providers, OpenAI, Google Maps, preview login, production URLs) are outside this doc; where workflows may hold them is in [workflow secrets](testing-and-tooling.md#workflow-secrets).

## Orca

- **Base ref**: the repository default (`origin/HEAD` = `origin/dev`), with Settings → Git → "Keep Local Main Up to Date" on. Do not set a repository-specific base ref of `dev`: Orca then neither fetches nor updates it, and new worktrees start from a stale tree that lacks the current rules and hooks.
- **Setup**: `bun install`, and agents start only after setup finishes. [`.worktreeinclude`](../../.worktreeinclude) copies `apps/server/.dev.vars` and `apps/web/.env` so `bun run dev` works in a new worktree. Because every worktree then holds real secrets, [`.claude/settings.json`](../../.claude/settings.json) denies Claude Code reading `.dev.vars*` and `.env*` at any depth, keeping the `.example` files readable; the dev server and scripts read the files as before. The deny covers Claude Code's file tools and the shell commands it recognizes, not every program, so it makes leaking a secret into a transcript less likely without being a boundary.
- **Status sync**: the workspace board's "Sync board and issue status" changes the Linear status only when a card is dragged. Creating a workspace from a Linear task does not, so the agent sets In Progress itself.
- **Branch naming** for workspaces not created from Linear: prefix Git Username and "Auto-rename branch & worktree" give names like `HIRO15254/<slug>`; agents still use `feature/sa2-xxx`.

## PR watch

[`scripts/pr-watch.ts`](../../scripts/pr-watch.ts) lets the agent that opened a PR learn what the owner, the reviewer, and CI do on it, so a review is answered by the agent that holds the implementation context. It needs only `gh` and a harness that re-invokes the agent when a background command exits, and no terminal host, daemon, or webhook. It is the only background watch an agent keeps for its PR.

- **Flow.** The agent runs `bun run pr-watch` in the background right after opening its PR and again after each batch until it reports the PR merged or closed. The script finds the PR from the current branch (`--pr <n>` overrides), polls it every 30 s with one GraphQL query (cost 1 of the 5,000 hourly points), and exits with one batch 60 s after the last new item, at most 4 minutes after the first. What it has reported is kept per worktree in `<git dir>/pr-watch/<pr>.json`, so items that arrive while no watch runs are reported by the next one; the first run records what is already on the PR as seen. `C-PR-WATCH-RESUME` A merge or close ends the watch with a final batch and deletes the file.
- **An idle PR costs nothing.** The script has no time limit; only events end it, so the harness must let a background command wait without a deadline. Claude Code caps background commands at `max(7,200,000 ms, BASH_MAX_TIMEOUT_MS)` (2.1.293), so [`.claude/settings.json`](../../.claude/settings.json) raises `BASH_MAX_TIMEOUT_MS` to its ceiling, 2,147,483,647 ms (597 hours); the default timeout of other commands is unchanged. omp's `timeout` is in seconds, defaults to 300 s, and clamps other values to at most 3600 s, so only `timeout: 0` works there, whatever the model. Codex and Gemini CLI are unverified.
- **What wakes the agent.** Comments, reviews other than the empty `commented` review GitHub creates for a thread reply, inline comments, and any of these whose text changes. A bot comment counts only when it is the reviewer's round summary (`hasPublishedSummary` in [`scripts/review-gate.ts`](../../scripts/review-gate.ts): the summary heading or the `pr-review` trailer block) or its truncation notice.
- **What rides along.** Draft/ready, label, and reopen changes do not wake the agent and are listed as context in the next batch: without a comment there is nothing to do, and after ready the review result arrives on its own.
- **CI.** The same query reads the checks of the PR's latest commit, and each commit is reported once: at its first failed check, or when every check has finished without one. Checks of the agent workflows, `PR review` and `Claude Code`, are not CI: they run on the same commit when the PR is marked ready, labeled `re-review`, or reviewed, and the review's outcome arrives as the round summary. A result stays recorded while a check re-runs, so a re-run is reported only when it changes the result. A first watch reports CI that had already finished, so a push made just before starting is not lost. A green result must hold through the 60 s debounce, which covers the gap before a later job's check appears.
- **Loop guard.** Agents post as the owner's account, so pr-watch skips posts whose last line is `<!-- pr-watch-agent -->`; a post that only quotes the marker still arrives. State changes have no body to mark, and agents do not toggle draft/ready (`gh pr ready` is denied).
- **Untrusted text.** Text reaches the agent only from `HIRO15254`, `claude[bot]`, and `github-actions[bot]`, wrapped in `<untrusted-github-text>`. A closing tag inside the text is escaped to `&lt;/untrusted-github-text>`, so the text cannot end the wrapper and pass as batch content. `C-PR-WATCH-UNTRUSTED-TEXT` A post by anyone else is listed with its URL and without its text. GraphQL reports bot logins without `[bot]`; pr-watch adds it for `__typename: Bot`.
- **Limits.** Nothing is delivered while the agent's session is closed; the next watch reports what it missed. Starting two watches for one PR delivers each batch twice. Only a top-level session is re-invoked when its background command exits, so an agent that will own a PR runs as its own session.

## Agents and hooks

| Agent | Reads `AGENTS.md` via | Commit trailer detected by `.husky/commit-msg` from |
|---|---|---|
| Claude Code | `CLAUDE.md` (`@AGENTS.md`), plus `.claude/rules/` auto-loaded by path | `CLAUDECODE` |
| Codex | native | `CODEX_MANAGED_*` |
| Gemini CLI | [`.gemini/settings.json`](../../.gemini/settings.json) `context.fileName` | `GEMINI_CLI` |

- [`.claude/settings.json`](../../.claude/settings.json) denies Claude Code merging a PR or marking it ready (`gh pr merge` / `gh pr ready` with or without global flags, the `gh api` REST and GraphQL forms, and the GitHub MCP `merge_pull_request` / `update_pull_request` tools) and publishing a Release (`gh release create`), raises `BASH_MAX_TIMEOUT_MS` so [pr-watch](#pr-watch) can wait for days, and its Stop hook runs format, changed tests (`test:unit`, so D1 integration stays in CI), lint, and `check:rules`; `.husky/pre-commit` is skipped under Claude Code for that reason. The deny rules match command spellings, so another spelling or another program gets through: they guard against mistakes and are not a boundary. Codex and Gemini have no equivalent deny and follow the `AGENTS.md` text.
- `.husky/pre-commit` stages an unstaged generated route tree before lint-staged to avoid stash conflicts. When staged source files exist, it runs changed unit tests using Git-based selection; this includes unstaged changes and avoids Windows command-line length limits.
- `.husky/pre-push` and the `branch-name` job in `ci.yml` reject non-ASCII branch names ([`scripts/check-branch-name.ts`](../../scripts/check-branch-name.ts)); `claude-code-action` refuses them, so the automated review would never run.
- `claude.yml` starts an authoring session only for a `@claude` comment or review by an `OWNER`, `MEMBER` or `COLLABORATOR`, one at a time per issue or PR. It installs dependencies with `.github/actions/setup` and fixes the model and the turn limit in `claude_args`. It does not set `disableAllHooks`, so the session loads `.claude/settings.json` and its Stop hook runs format, changed tests, lint and `check:rules` before the session ends; the review session in `pre-merge-review.yml` disables hooks instead ([pr-review](pr-review.md)).
- Linear MCP is configured for all three agents (Gemini: `/mcp auth linear`).

## Discovery

Agents find problems and file them, with evidence, to Linear Triage; a human only decides whether to accept. Discovery runs never write code, push, or open PRs.

- **Review findings.** The reviewer lists established `[pre-existing]` problems in its trailer (`preExisting`, at most three). The `file findings` job of `pre-merge-review.yml` receives the trailer as a job output, checks out the base branch and runs its [`scripts/file-preexisting-issues.ts`](../../scripts/file-preexisting-issues.ts), so PR code never runs with `LINEAR_API_KEY`. It files them after a published round with label `source/review`, deduplicating on a fingerprint of file and title that is stored in the issue description, so round 2 or a re-review does not file them again. Without `LINEAR_API_KEY` (or on a fork PR) it only warns.
- **Code audit.** The [`audit` skill](../../.claude/skills/audit/SKILL.md) audits one unit per run. Granularity is the point: one run reading a whole domain (`live-sessions` alone is about 20k lines) only skims, so a unit is at most about 4k non-test lines and the cycle is short.
- **Unit selection** is computed from git by [`scripts/audit-select.ts`](../../scripts/audit-select.ts), not from a manifest, so moving or adding files needs no re-slicing. Directories are split recursively until they fit the budget, loose files of an oversized directory are chunked by file name, and small neighbours are merged into one unit (a ledger row path joins parts with `+`), which gives about 26 units today — a full cycle of under a month at one unit a day. A unit's score is `(lines changed since its last audit + average age in days × √size) × risk weight` (api, db, auth, server 1.5; mcp 1.2; web 1.0); a unit unaudited for 30+ days or never audited is chosen first, so quiet code is not starved by busy code. `C-AUDIT-STALE-FIRST` A unit with at least 25% of its lines changed since one common audit is reviewed as a diff, otherwise swept. `C-AUDIT-DIFF-MODE` Roots are every `apps/*/src` and `packages/*/src`, found from git, so a new package is audited without a change; `record` also drops ledger rows that no longer cover any file. The risk weights and the path → rule-file map are the one hand-kept part, `RISK_WEIGHTS` and `RULES` in `audit-select.ts`: when adding a rule file under `.claude/rules/`, update `RULES` too.
- **Ledger.** The Linear document "Audit ledger" (project エージェント半自動運用) holds one row per audited path: SHA, UTC timestamp, agent, issues filed. The timestamp is to the second because two agents run on the same UTC day and the next agent is decided by the latest row; a bare date made the Codex run skip every other day. It is state, not history, so it is a document the run overwrites rather than an issue that collects comments. The audit writes it with `audit-select.ts record`, which replaces only the rows the unit covers.
- **Limits.** Medium and Low issues: at most 3 per run, and none while 10 or more `source/audit` issues sit in Triage, so filing follows how fast the human can accept. High and Urgent issues are exempt from both: at most 10 per run, filed even when the queue is full, because a serious problem should not wait behind unaccepted minor ones. The caps are runaway guards, not quotas.
- **Run wrapper.** Orca has no model or effort setting, so an automation would run on whatever the agent's global config says at that moment, and the owner changes that config in interactive sessions. Each automation prompt is therefore just `bun scripts/audit-run.ts <agent>` plus "report its output"; [`scripts/audit-run.ts`](../../scripts/audit-run.ts) starts the real session with the model and effort written in the repo (Claude `opus` / `xhigh`, Codex `gpt-5.6-sol` / `xhigh`) and full permissions, feeding the instruction on stdin. Changing a model is a reviewed diff. The wrapper runs for as long as the audit does, so the prompt asks the outer agent to run it with the longest allowed tool timeout (or in the background and wait); a timeout shorter than the audit would cut the inner session off before it saves the ledger. The Codex MCP login for Linear must be done once (`codex mcp login linear`).
- **Permissions.** The run is unattended, so nothing can answer a prompt: it fetches and checks out `origin/dev`, runs `bun install` and Vitest, writes a temporary ledger file, and calls Linear MCP tools whose names come from each agent's user configuration. An allowlist could be proven only by a live audit, which files real issues, so both agents keep full permissions. Claude additionally gets [`scripts/audit-claude-settings.json`](../../scripts/audit-claude-settings.json), which denies editing, committing, pushing, `gh pr` / `gh api` / `gh release` / `gh workflow`, and wrangler; Claude Code enforces deny rules even with permission checks skipped. Codex has no per-command deny list. Like the repository's deny list, this guards against mistakes, not against a determined agent.
- **Schedule.** Two Orca automations, started disabled and enabled after a manual run was checked: `Code audit (claude)` daily at 03:00 JST and `Code audit (codex)` daily at 15:00 JST. Orca ignored `INTERVAL=2` and `DTSTART`, so alternate days were not possible; instead each run stops unless it is its agent's turn (the selector alternates by the last run's agent), which makes two units a day and a cycle of about two weeks, bounded by the Triage backpressure. Each prompt runs the wrapper above and reports its output. Codex needs the Linear MCP login, `bun`, and `gh` in its Orca environment. Orca's run status `completed` only means the prompt was handed over, not that the audit finished (a run takes about 25 minutes): judge a run by the ledger row and the filed issues. Orca and the PC must be running. Rule and doc staleness is not a scheduled discovery source: stale references are caught by `check:rules` and by the maintenance triggers in `AGENTS.md`. The scheduled run is not the timer-based check-in that `AGENTS.md` forbids after opening a PR.

## Delegated run

The [delegated run](delegated-run.md) is driven by an Orca bot of the owner. A bot is a persona that Orca keeps outside the repository, in `~/.orca/bots/<name>/` (`SOUL.md`, `MEMORY.md`, `memory/`), so what it has to be given is recorded here.

- **`SOUL.md`** carries only the mission below, next to whatever persona the owner wrote. The rules stay in `delegated-run.md`, where a change is a reviewed diff; a copy in `SOUL.md` would drift. Only the prohibitions are repeated, because the deny rules in [`.claude/settings.json`](../../.claude/settings.json) may not reach the bot's own session. Restore the block from here if the file is ever rewritten.

  ```md
  ## Mission: Sapphire2 delegated run (until v4.0.0)

  You run the delegated run of the repository HIRO15254/sapphire2 in the owner's place.
  The rules are docs/design/delegated-run.md and AGENTS.md on origin/dev. Read both at the start of every cycle and follow the files, not your memory of them.
  The state is the Linear document "v4 自律運用の状況" (project UI v3). Keep the queue and its progress there, not in MEMORY.md.
  You coordinate and never write code: each item is implemented by a worker agent in its own Orca workspace.
  Never merge a pull request, never mark a draft ready, never release, and never start an issue assigned to the owner as an item.
  Write to the owner only when the run stops, when a stage ends, and once a week.
  ```

- **State** is the Linear document "v4 自律運用の状況" (project UI v3), not the bot's memory: the memory files are Orca's to reorganize, and a Linear document is visible to the owner and to every worker.
- **Schedule.** One schedule on the bot, every 2 hours, created disabled and enabled after a trial in which one item is taken to its merge by cycles started by hand. Check the next run times after creating it, because Orca ignored `INTERVAL=2` in the audit's schedule. The prompt is `Run one cycle of the delegated run: follow "Each bot cycle" in docs/design/delegated-run.md on origin/dev.` The schedule, not GitHub events, drives the bot: merges are made by the workflow, and a schedule also recovers after the PC was off.
- **Workers.** The bot creates one Orca workspace per item from the Linear issue and starts the worker with `Work on SA2-NNN as an item of the delegated run: follow "One item" in docs/design/delegated-run.md together with AGENTS.md.` A worker is a top-level session, so [pr-watch](#pr-watch) works as for any other PR.
- **Stopping.** The owner disables the schedule or writes Stopped as the first line of the status document; the bot writes the same line when a stop condition holds. Orca and the PC must be running for the run to advance. The audit automations run independently; pausing them during the run is the owner's choice.

## Released step

[`scripts/release-linear-issues.ts`](../../scripts/release-linear-issues.ts) takes the merged PRs whose merge commit lies between the previous tag and the release merge, asks Linear for the issues attached to each PR (`attachmentsForURL`), and moves the Sapphire2 issues in Done to Released. It does not use `(SA2-xxx)` in titles or branch names, which no check guarantees. An issue that is not Done at release time (a phase issue still open for non-code work) is moved to Released by hand when it closes.
