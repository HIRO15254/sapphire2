# Deployment Guide

> **[日本語版はこちら](deploy.ja.md)**

## 1. Overview

This repository is built on Cloudflare Workers + D1 architecture.

- **API Server**: Cloudflare Workers (Hono)
- **Frontend**: Cloudflare Pages (Vite SPA)
- **Database**: Cloudflare D1 (SQLite via Drizzle ORM)

The Worker also serves the MCP endpoint (`/mcp`) and its OAuth discovery routes (`/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`). These need **no additional env vars or secrets** — the OAuth provider derives its URLs from `BETTER_AUTH_URL` and `CORS_ORIGIN`. See [mcp.md](mcp.md).

### Deployment Environments

| Environment | Trigger | Description |
|-------------|---------|-------------|
| **Local** | `bun run dev` | `wrangler dev` (local Workers simulation) |
| **Preview** | PR opened, synchronized, or reopened, except fork PRs, `release/*` PRs, and PRs that change only Markdown or `docs/` | Isolated Worker and D1 per PR; PR branch deployment in the shared Pages project |
| **Dev** | Push to `dev` or workflow dispatch | Stable Worker and Pages URLs; D1 is recreated and seeded on each deploy |
| **Production** | GitHub Release published or workflow dispatch | Deploy Worker + Pages after CI passes |

## 2. Prerequisites

- [Cloudflare](https://dash.cloudflare.com/sign-up) account with Workers Paid. D1's input limit is derived from the 1,000 queries per Worker invocation available on Paid.
- GitHub repository admin access (required for Secrets configuration)
- [Bun](https://bun.sh/) installed locally
- [Node.js](https://nodejs.org/) 22.22.2 or later on the 22 line, or 24.15.0 or later, installed locally (required to run the Cloudflare Wrangler CLI, Vitest and Ultracite; Bun remains the package manager)

> Wrangler creates local D1 state for local development. Preview and dev databases are created by the workflows through the Cloudflare API; production uses the existing database configured in `apps/server/wrangler.toml`.

## 3. Local Development

### 3.1 Configure Environment Variables

Copy the server and web environment variable templates.

```bash
cp apps/server/.dev.vars.example apps/server/.dev.vars
cp apps/web/.env.example apps/web/.env
```

Edit `apps/server/.dev.vars` with your server-side configuration:

```
OPENAI_API_KEY=your-openai-api-key
BETTER_AUTH_SECRET=your-secret-at-least-32-characters-long
BETTER_AUTH_URL=http://localhost:8787
CORS_ORIGIN=http://localhost:3001
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_MAPS_API_KEY=your-google-maps-api-key
DISCORD_CLIENT_ID=your-discord-client-id
DISCORD_CLIENT_SECRET=your-discord-client-secret
```

`OPENAI_API_KEY` and `GOOGLE_MAPS_API_KEY` are optional unless AI extraction or Google Places search is used.

`apps/web/.env` configures the Vite client. Its default `VITE_SERVER_URL` points to the local API at `http://localhost:8787`.

`BETTER_AUTH_URL` and `CORS_ORIGIN` must be HTTP(S) origins without credentials, a path, query, or fragment. A trailing slash is accepted and normalized.

### 3.2 Run Migrations

```bash
bun run db:migrate:local
```

### 3.3 Start Development Server

```bash
bun run dev
```

- API: `http://localhost:8787` (Wrangler runs with Node.js)
- Web: `http://localhost:3001` (Vite)

## 4. Cloudflare Setup

### 4.1 Create API Token

1. [API Tokens page](https://dash.cloudflare.com/profile/api-tokens) → "Create Token"
2. Choose "Custom token" with the following permissions:
   - **Account** > **Cloudflare Pages** > **Edit**
   - **Account** > **Workers Scripts** > **Edit**
   - **Account** > **D1** > **Edit**

### 4.2 Find Account ID

Cloudflare Dashboard → "Workers & Pages" overview page → right sidebar

### 4.3 Create Pages Project

```bash
bunx wrangler pages project create sapphire2-web --production-branch main
```

See the [Cloudflare Pages Wrangler commands](https://developers.cloudflare.com/workers/wrangler/commands/pages/).

### 4.4 Create the Production D1 Database

Remote D1 databases are not created by `db:migrate:remote`. Create the production database once:

```bash
bunx wrangler d1 create sapphire2-db
```

Copy the returned `database_id` into `apps/server/wrangler.toml` and keep `binding = "DB"` and `database_name = "sapphire2-db"` aligned with the Worker configuration.

The preview and dev workflows create their environment-specific databases through the Cloudflare API; do not reuse the production ID for those environments.

See the [Cloudflare D1 Wrangler commands](https://developers.cloudflare.com/d1/wrangler-commands/).

## 5. OAuth Provider Setup

### Google OAuth

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create or select a project
3. Navigate to "APIs & Services" > "Credentials"
4. Create "OAuth 2.0 Client ID" (Web application type)
5. Add authorized redirect URIs:
   - Local: `http://localhost:8787/api/auth/callback/google`
   - Production: `https://<your-worker>.workers.dev/api/auth/callback/google`

### Discord OAuth

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a new application
3. Go to "OAuth2" settings
4. Add redirects:
   - Local: `http://localhost:8787/api/auth/callback/discord`
   - Production: `https://<your-worker>.workers.dev/api/auth/callback/discord`

## 6. GitHub Secrets Configuration

### Repository Variables

Add via **Settings > Secrets and variables > Actions > Variables tab > New repository variable**.

| Variable Name | Source | Description |
|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare | Workers & Pages overview page |

### Repository Secrets

Add via **Settings > Secrets and variables > Actions > Secrets tab > New repository secret**.

#### Shared

| Secret Name | Source | Description |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare | Token with Workers/Pages/D1 edit permissions |

#### Production Worker

The production deploy passes the secrets below, by these names, to the production Worker only. Preview and dev Workers get their own values from the `PREVIEW_` secrets ([below](#preview-and-dev-workers)).

| Secret Name | Source | Description |
|---|---|---|
| `BETTER_AUTH_SECRET` | Self-generated | `openssl rand -base64 32` (32+ characters) |

#### OAuth (Google/Discord)

| Secret Name | Source | Description |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Google Cloud Console | OAuth 2.0 Client ID |
| `GOOGLE_CLIENT_SECRET` | Google Cloud Console | OAuth 2.0 Client Secret |
| `DISCORD_CLIENT_ID` | Discord Developer Portal | OAuth2 Application Client ID |
| `DISCORD_CLIENT_SECRET` | Discord Developer Portal | OAuth2 Application Client Secret |

#### Feature APIs (optional)

| Secret Name | Source | Description |
|---|---|---|
| `OPENAI_API_KEY` | OpenAI | Enables AI-assisted extraction |
| `GOOGLE_MAPS_API_KEY` | Google Cloud | Enables Google Places search |

#### Preview and dev Workers

Preview and dev Workers never receive a production secret: `preview-deploy.yml` and `dev-deploy.yml` read only `PREVIEW_` secrets, `CLOUDFLARE_API_TOKEN` and `GITHUB_TOKEN`, and `bun run check:rules` rejects any other `secrets.*` reference in them (and in `preview-cleanup.yml`). Each `PREVIEW_<NAME>` becomes the Worker secret `<NAME>` and is shared by every preview and the dev Worker.

| Secret Name | Required | Description |
|---|---|---|
| `PREVIEW_BETTER_AUTH_SECRET` | Yes | A value distinct from the production `BETTER_AUTH_SECRET`, generated the same way. Without it the "Deploy Worker with its secrets" step fails |
| `PREVIEW_GOOGLE_CLIENT_ID` / `PREVIEW_GOOGLE_CLIENT_SECRET` | No | A Google OAuth client for non-production. Without it the Worker does not register the Google provider and the Google button fails |
| `PREVIEW_DISCORD_CLIENT_ID` / `PREVIEW_DISCORD_CLIENT_SECRET` | No | A Discord OAuth application for non-production. Without it the Worker does not register the Discord provider and the Discord button fails |
| `PREVIEW_OPENAI_API_KEY` | No | A key from a separate OpenAI project with a hard budget. Without it AI extraction returns its missing-key error and icon suggestions fall back to local matching |
| `PREVIEW_GOOGLE_MAPS_API_KEY` | No | A separate, quota-capped Google Maps key. Without it Google Places search is unavailable |

An optional secret that is not set is deleted from the Worker on the next deploy, so a value set earlier does not linger.

#### Preview Auto-Login

| Secret Name | Source | Description |
|---|---|---|
| `PREVIEW_LOGIN_EMAIL` | Self-created | Test account email for auto-login in preview. The preview and dev seeds keep this account's email and password ([seeding](#preview-and-dev-database-seeding)) |
| `PREVIEW_LOGIN_PASSWORD` | Self-created | Test account password for auto-login in preview |

The preview build signs in as this account whenever `/login` opens, and resumes a pending MCP authorize request. After you sign out, the same browser tab stays on the login form, so the sign-in, sign-up, passkey and social states can be checked by hand; a new tab signs in again. A failed auto-login is logged to the browser console. Both values are built into the preview bundle as `VITE_` variables, so anyone who can open a preview can read them: use a test account that holds no real data.

### Production Environment

| Secret Name | Source | Description |
|---|---|---|
| `PRODUCTION_API_URL` | Cloudflare | Production Worker URL (e.g., `https://sapphire2-api.<subdomain>.workers.dev`) |
| `PRODUCTION_WEB_URL` | Cloudflare | Production Pages URL (e.g., `https://sapphire2-web.pages.dev`) |

> Set `PRODUCTION_API_URL` / `PRODUCTION_WEB_URL` after the first deployment using the actual URLs. Use custom domains if available.

### Release Automation (optional)

| Secret Name | Source | Description |
|---|---|---|
| `LINEAR_API_KEY` | Linear personal API key | Lets `release.yml` move the release's issues from Done to Released. Needs write access to the Sapphire2 team's issues. Without it the release still ships and the issues stay in Done |

## 7. Customization

### Changing the Worker Name

Worker names are configured independently for production, dev, and per-PR previews. Keep these locations aligned when renaming them:

- production `name` in `apps/server/wrangler.toml`
- `WORKER_NAME` in `.github/workflows/dev-deploy.yml`
- the `WORKER_NAME` prefix in `.github/workflows/preview-deploy.yml`
- `WORKER_PREFIX` in `.github/workflows/preview-cleanup.yml`

### Changing the Pages Project Name

Update every workflow that deploys or cleans up Pages:

- `PAGES_PROJECT` in `.github/workflows/preview-deploy.yml`
- `PROJECT_NAME` in `.github/workflows/preview-cleanup.yml`
- `PAGES_PROJECT` in `.github/workflows/dev-deploy.yml`
- the `--project-name` argument in `.github/workflows/production-deploy.yml`

### Production Deployment

`release.yml` publishes the tag and GitHub Release, then explicitly dispatches `production-deploy.yml` at that tag because releases created by the default `GITHUB_TOKEN` do not recursively start another workflow. `production-deploy.yml` also supports external `release: published` events and manual `workflow_dispatch` redeploys. The pipeline is CI → migration → [data audit](design/data-audits.md) → Worker deploy → Pages deploy. The audit runs `bun scripts/audit-data-model.ts --remote --database sapphire2-db` and can be rerun manually; its failure blocks both deployments.

`release.yml` then moves the release's Linear issues from Done to Released with [`scripts/release-linear-issues.ts`](../scripts/release-linear-issues.ts). The release's PRs are the merged PRs whose merge commit lies between the previous tag and the release merge, and the issues are the ones Linear linked to those PRs. Only issues in Done move. The step may fail without holding back the release.

Uses `concurrency` for sequential execution. The CI job calls the same reusable [`checks.yml`](../.github/workflows/checks.yml) as pull-request CI, so dev and production deploys pass the identical gate; deployment is skipped if it fails.

### Preview and dev database seeding

Dev recreates its D1 database on every deployment; preview reuses its database after the first deployment. A new database is migrated to the production database's latest applied migration, seeded from a scrubbed data-only production export, then migrated through the remaining files. Existing preview databases receive migrations without being reseeded. Dev then runs `bun scripts/audit-data-model.ts --remote --database sapphire2-db-dev --config apps/server/wrangler.toml`; a failed query or violation fails the job and blocks Worker deployment. The audit reports statuses and row counts without patching data; see the [catalogue](design/data-audits.md) for local and remote usage.

The raw export never reaches a non-production database or the log. `wrangler d1 export` prints a presigned download URL for the export file, valid for an hour, and this repository's Actions logs are public. Both seed steps therefore send its output to `export.log` and print it only on failure, with URLs removed. [`scripts/scrub-seed.ts`](../scripts/scrub-seed.ts) replays it into an in-memory SQLite built from the same migrations, applies `SCRUB_POLICY`, and writes `seed.sql`, which is the only data file the workflows import. The policy drops the `session`, `verification`, `passkey` and `oauth_*` rows and the `d1_migrations` rows; nulls the passwords and provider tokens in `account`; and replaces `user.email` with `user-<id>@scrubbed.invalid` and `user.image` with NULL. All other rows are copied unchanged, so each user keeps their data and their `account` links. Sign-in to a seeded account by password or passkey does not work in preview or dev, with one exception: both seed steps pass `--keep-login-email` with the `PREVIEW_LOGIN_EMAIL` secret, and the account with that email keeps its email and its `credential` password hash, so the preview auto-login and a manual dev sign-in still work. That password is already in every preview bundle. Its provider tokens, sessions and passkeys are removed like everyone else's. The exemption is temporary: SA2-675 replaces it with a preview-only user. A table or column with no scrub decision fails the scrub, and with it the seed, instead of being copied. Production can be many migrations behind `dev`, so the policy covers every table and column that any prefix of the migration history creates, legacy tables included. `scripts/__tests__/scrub-seed.test.ts` fails first, when a migration adds one. `bun run check:rules` rejects a workflow that prints the `d1 export` output to the log, or imports the export without passing it through the script. The script runs from the checked-out branch. It protects against accidental copies, not against a same-repository pull request that edits the script or the workflow.

During import, triggers read from `sqlite_master` are dropped so the dump's derived rows are not duplicated. An exit trap re-arms them even after a failed import; re-arm failure also fails the job. The re-arm file prefixes CREATE statements with DROP statements because SQLite does not retain `IF NOT EXISTS` in stored trigger definitions. Foreign keys are disabled for the dump, then enabled through a separate import and checked before remaining migrations run.

Preview resolves database names exactly; duplicate-name error 7502 is treated as an existing database, while another creation response without an ID is re-resolved and treated as new. The web build passes `GITHUB_TOKEN` to the releases plugin to avoid unauthenticated API rate limits.

Release notes use the Claude action's structured output and reject an empty or invalid `release_notes` field before publishing. The dispatch uses `actions: write` and the release tag, so production checks out the released tree.

Before a release that requires restore-based migration recovery, freeze data entry, retain the previous deployable tag, and record a D1 Time Travel bookmark immediately before migration: `bunx wrangler d1 time-travel info sapphire2-db -c apps/server/wrangler.toml`. Do not allow writes during migration and deployment. If migration or the audit fails, do not patch forward or retry the partial chain: restore with `bunx wrangler d1 time-travel restore sapphire2-db --bookmark=<bookmark> -c apps/server/wrangler.toml`; if the Worker was replaced, redeploy the previous tag with `gh workflow run production-deploy.yml --ref <previous tag>`. Fix on `dev` and rehearse before retrying. Restoration loses writes after the bookmark. Verify the release before resuming data entry. Follow the [migration rules](../.claude/rules/db-migrations.md) for the applicable recovery policy.

## 8. Verification

### Preview

1. Create a test branch and open a PR (new commits and reopened PRs redeploy the same preview environment)
2. Check "Preview Deploy" in the Actions tab
3. Preview URLs will be posted as a PR comment
4. Auto-cleanup on PR close; an auto-merged PR is cleaned by the dispatch from the review `outcome` job, and a daily sweep deletes the preview of any PR that is not open

### Production

1. Publish a GitHub Release (merge a `release/vX.Y.Z` PR into `main`)
2. Check "Production Deploy" in the Actions tab
3. Access the Worker URL and Pages URL

## 9. Troubleshooting

### `CLOUDFLARE_API_TOKEN` Permission Error

```
Error: Authentication error
```

Verify the API token has Workers Scripts **Edit** + Cloudflare Pages **Edit** + D1 **Edit** permissions.

### D1 Migration Failure

```
Error: D1_ERROR
```

Check the `d1_databases` configuration in `apps/server/wrangler.toml`.


### Worker Deployment Failure

```
Error: compatibility_date is too old
```

Update `compatibility_date` in `apps/server/wrangler.toml`.

### Pages Deployment Failure

```
Error: A project with this name does not exist
```

Create the project first: `bunx wrangler pages project create sapphire2-web --production-branch main`

### Preview Cleanup Failure

When a deletion fails, the Preview Cleanup job fails and the PR's "Preview Environment" comment lists every resource that may still exist with the Cloudflare error, instead of saying the preview was cleaned up. Every deletion is attempted even after an earlier one fails, and 429, 5xx and network errors are retried three times with a 1 s, 2 s, then 4 s wait. A resource that is already gone (404, or missing from the list) counts as cleaned up. Every page of the Cloudflare lists is read, and a resource seen on two pages is deleted once. The Workers, Pages deployments and D1 databases of every PR that is not open are deleted too; they are listed before the open PRs, so a PR opened during the run keeps its preview. If open PRs cannot be listed, nothing of another PR is deleted. The daily scheduled run does only that sweep and fails when something is left.

1. Fix the cause shown in the comment, such as the [token permissions](#cloudflare_api_token-permission-error).
2. Open the cleanup run linked from the comment and choose **Re-run failed jobs**. The rerun repeats every deletion and rewrites the comment.
3. To delete by hand instead, replace `<N>` with the PR number:
   - Worker: `bunx wrangler delete --name sapphire2-api-pr-<N>` (a "Worker of a closed PR" row names its Worker)
   - D1 database: `bunx wrangler d1 delete sapphire2-db-pr-<N>`
   - Pages deployment: the comment shows its ID in parentheses. The branch's latest deployment carries the `pr-<N>` alias and is deleted only with `force=true`:

     ```sh
     curl -X DELETE \
       "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects/sapphire2-web/deployments/<deployment id>?force=true" \
       -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}"
     ```

## 10. Architecture

### Preview Deploy (on PR open, synchronize, or reopen)

```
PR open/synchronize
  |
  +-> Create D1 database (pr-<number>)
  |     |
  |     +-> Run migrations
  |           |
  |           +-> Deploy Worker (sapphire2-api-pr-<number>)
  |                 |
  |                 +-> Deploy Pages (pr-<number> branch)
  |                       |
  |                       +-> Post preview URLs as PR comment
```

### Cleanup (on PR close, auto-merge dispatch, manual dispatch, or daily schedule)

```
PR close/merge, dispatch with pr_number, or schedule
  |
  +-> Wait for a running Preview Deploy of the PR (shared concurrency group); refuse an open PR
  |
  +-> List every page of Workers, Pages deployments and D1 databases -> list open PRs
  |
  +-> Delete this PR's Worker, Pages branch deployments and D1 database (skipped without a PR)
  +-> Delete the Workers, Pages deployments and D1 databases of every PR that is not open
  |     (each deletion runs even if an earlier one failed; 429/5xx/network errors are retried)
  |
  +-> Everything deleted or already gone -> mark the PR comment as cleaned up
  +-> Any deletion failed -> list what may remain in the PR comment and fail the job
  +-> Scheduled sweep -> write the result to the job summary; fail the job if something is left
```

### Dev Deploy (on push to `dev`)

```
push to dev
  |
  +-> CI -> Recreate D1 -> Base migrations -> Seed -> Remaining migrations -> Audit -> Worker deploy (sapphire2-api-dev) -> Pages deploy (dev)
```

### Production Deploy (on release PR merge or manual dispatch)

```
release PR merged into main
  |
  +-> release.yml: create tag + GitHub Release
        |
        +-> Dispatch production-deploy.yml at the tag
        |     |
        |     +-> CI (type check, lint, test)
        |           |
        |           +-> Migration -> Audit -> Worker deploy -> Pages deploy
        |
        +-> Move the release's Linear issues from Done to Released
```

### Tech Stack

```
                    ┌─────────────────┐
                    │  Cloudflare CDN │
                    └────────┬────────┘
                ┌────────────┴────────────┐
        ┌───────┴───────┐         ┌───────┴───────┐
        │   Pages       │         │   Workers     │
        │   (React SPA) │ ──API──>│   (Hono)      │
        └───────────────┘         └───────┬───────┘
                                          │
                                  ┌───────┴───────┐
                                  │   D1          │
                                  │   (SQLite)    │
                                  └───────────────┘
```
