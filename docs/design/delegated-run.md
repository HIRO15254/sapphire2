# Delegated Run to v4.0.0

A time-limited operating mode in which a scheduled agent takes an approved queue of issues to a releasable v4.0.0 while the owner is away. The owner starts it by merging the PR that adds this file (SA2-691) and can stop it at any time. The plan, the queue and the reasons are in the [handover document](https://claude.ai/artifact/WjA6KZxauPNUje1afLtCk9); this file holds the rules an agent needs inside the repository. Outside the run, and for every agent other than the run's, [`AGENTS.md`](../../AGENTS.md) applies unchanged.

The run ends when every queue issue is Done or parked, U05–U11 are on `dev`, and gates 1 and 2 of SA2-422 hold. It never releases to production.

## What the run changes

| Topic | `AGENTS.md` | During the run |
|---|---|---|
| `level` label | Set only by the human | The run's agent sets `auto-merge` on issues listed in the queue and on issues it splits from them. One exception outside the queue: an Urgent issue of size S or smaller that touches no protected path. |
| Opening a PR | Draft, never ready | Ready, because every queue issue is `auto-merge` |
| Automatic review rounds | — | Four (`MAX_AUTO_ROUNDS`), then the item is parked |
| Watching a PR | `pr-watch`, no timer-based check-in | The scheduled run looks at its open PRs once per run and does not keep `pr-watch` |
| One PR per issue | A phase is one issue | A phase is split into one issue per PR; the phase issue stays open as the specification. A bundle of review issues gets a parent issue, and the originals are set Done after the merge. |
| Rule files | Updated in the task that changes the convention | Kept out of feature PRs (see below) |

Merging stays with the `outcome` job of `pre-merge-review.yml`. The agent never merges, never marks a draft ready, and never touches an issue assigned to the owner.

## Two merge routes

The workflow decides the route from the diff ([`pr-review.md`](pr-review.md#outcome-job-linear-status-and-auto-merge)):

- **Machine**: no protected path is touched. Approve in an automatic round → merged into `dev` → Done.
- **Human**: a protected path is touched (`packages/db/src/migrations/**`, `packages/auth/**`, `apps/server/wrangler.toml`, `.github/**`, `.claude/**`, `AGENTS.md`, `CLAUDE.md`, `.gemini/**`, `.husky/**`, `scripts/review-*.ts`). The PR is taken to approve and left at Ready to Merge for the owner. This is not parking. If such a PR later conflicts with `dev`, the run pushes one follow-up merge.

One line in `.claude/rules/` or `AGENTS.md` sends a whole feature PR to the human route. A feature PR therefore carries no edit to those files. The text of the rule change goes to the stage's "rule update" issue, the feature issue names that issue as the destination, and one rule-update PR per stage waits for the owner. Agents read the open rule-update issue together with `.claude/rules/`. When the subject of an issue is a rule or a workflow, it is not split and takes the human route as a whole.

## Each scheduled run

1. Read the status document in Linear ("v4 自律運用の状況", project UI v3). It holds the stage, the queue and its progress, the open PRs, the PRs waiting for the owner with their merge order, the parked issues, and the issues that were given `level`.
2. Look at the run's open PRs. Merged → close out the issue. Red CI → one batched fix push, at most two per PR. Review findings → one batched push per round, or a refutation with evidence.
3. If fewer than four run PRs are open (one live-screen, one records-screen, two fixes; PRs waiting for the owner are not counted), start the first queue row whose prerequisites are Done.
4. Rewrite the status document.

## One item

1. Read the issue, its comments, the phase issue it was split from, and for a screen the boards of that page of the design canvas.
2. For a review finding, check on `origin/dev` that it still holds; when it does not, say why in the issue and drop it.
3. Decide open points in this order and write them as an issue comment headed "自律運用での決定" before implementing: the issue and its comments; the board as drawn; merged screens (U01, U02, U03, U12) and the recorded UI decisions; parity with tag `v3.5.2`; no new feature that no source specifies (file it to Backlog and name it); no API or schema change; the smaller, reversible option.
4. Branch `feature/sa2-NNN` from `origin/dev`, stacked at most one deep on an open run PR.
5. Run the scoped checks in [Testing](../../AGENTS.md#testing). For a screen, operate it at 390 px width, compare it with each board, and attach the screenshots and a list of points for the owner to check on a real phone.
6. Open the PR ready, with one `(SA2-NNN)` in the title. Keep it near 2,000 changed lines and never above 3,000; split the issue instead.
7. Answer each review round in one push.
8. After the merge, add one line to the phase issue saying what landed.

A deferral always names a Backlog issue, created without a `level` label.

## Pull requests closed on 2026-12-03

The owner closed all eleven open PRs before the run; their branches remain. The run re-submits that work as new PRs and never reopens a closed PR, because the reopened PR would carry its old round count. Merge `origin/dev` into the old branch, repeat the checks, move rule-file edits to the rule-update issue, and open a new PR. `feature/sa2-405` (U03) and `feature/sa2-399` (U02, stacked on U03) exceed the size limit and are split into two or three PRs each from the existing code. Old branches are not deleted.

## Parking and stopping

Park one item — Needs Input, with the question and the material needed to answer it as an issue comment — and move on when: four automatic rounds end without approve; CI is still red after two fix pushes; an open point cannot be decided by the order above and cannot be deferred; a slice stays above 3,000 changed lines after splitting; or the work turns out to need a migration, an auth change or a production change that the issue did not foresee.

Stop the whole run — disable the scheduled task and send the owner one message — when: `dev` CI or the dev deploy turns red after a run merge and one fix PR does not repair it (open a revert PR first); the data-model audit fails; a secret or personal data may have been exposed; five items in a row are parked; GitHub or Linear access fails for a day; or the same failure repeats three times.

New Triage issues are sorted but not worked, except the Urgent case in the table above. Any other Urgent issue stops the run.

## Records

Specification decisions, deferrals and departures from a board go to the phase issue. The run's state goes to the status document, which is overwritten, not appended. The owner hears from the run only when it stops, when a stage ends, and once a week.
