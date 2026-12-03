# sapphire2

> **[日本語版はこちら](README.ja.md)**

A poker tracking application built with React, TanStack Router, Hono and tRPC.

## Tech Stack

- **React 19** + **TanStack Router** - Type-safe file-based routing
- **TailwindCSS** + **shadcn/ui** - Styling and UI components
- **Hono** - Lightweight server framework on Cloudflare Workers
- **tRPC v11** - End-to-end type-safe APIs
- **Drizzle ORM** + **Cloudflare D1** - Database (SQLite)
- **Better Auth** - Authentication (email/password, Google, Discord OAuth)
- **MCP Server** - Remote MCP endpoint at `/mcp` (Streamable HTTP + OAuth) for AI agents — see [docs/mcp.md](docs/mcp.md)
- **Bun** - Package manager and runtime
- **Biome** (Ultracite) - Linting and formatting
- **Husky** - Git hooks
- **PWA** - Progressive Web App support

## Project Structure

```
sapphire2/
├── apps/
│   ├── web/            # Frontend (React 19 + Vite + TanStack Router)
│   └── server/         # API (Hono + tRPC on Cloudflare Workers)
├── packages/
│   ├── api/            # tRPC router and context
│   ├── auth/           # Better Auth configuration
│   ├── config/         # Shared TypeScript config
│   ├── db/             # Drizzle ORM schema and migrations
│   ├── env/            # Environment variable validation (Zod)
│   └── mcp/            # MCP server and tool definitions
├── AGENTS.md           # Agent guide (source of truth); CLAUDE.md imports it via @AGENTS.md
├── .claude/            # Claude Code config (rules, skills, settings)
├── docs/
│   ├── design/         # Design decisions and domain invariants
│   ├── deploy.md       # Deployment guide (EN)
│   └── deploy.ja.md    # Deployment guide (JA)
└── .github/workflows/
    ├── ci.yml               # PR checks (type check, lint, test)
    ├── claude.yml           # Claude GitHub integration
    ├── pr-target-guard.yml  # Release-only guard for `main`
    ├── pre-merge-review.yml # Pre-merge review automation
    ├── preview-deploy.yml   # Per-PR preview environment
    ├── preview-cleanup.yml  # Cleanup on PR close
    ├── dev-deploy.yml       # Dev environment deploy on push to `dev`
    ├── release.yml          # Release creation and production dispatch
    └── production-deploy.yml # Production deployment
```

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) installed
- [Node.js](https://nodejs.org/) 22.22.2 or later on the 22 line, or 24.15.0 or later, installed (runs the Cloudflare Wrangler CLI, Vitest, whose migration tests use `node:sqlite`, and Ultracite; Bun remains the package manager)

### Setup

1. Install dependencies:

```bash
bun install
```

2. Copy the server and web environment variable templates, then fill in your server values:

```bash
cp apps/server/.dev.vars.example apps/server/.dev.vars
cp apps/web/.env.example apps/web/.env
```

`apps/server/.dev.vars` contains the server-side configuration; edit it with your values.

```env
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

`apps/web/.env` configures the Vite client. Its default `VITE_SERVER_URL` points to the local API at `http://localhost:8787`.

3. Run database migrations:

```bash
bun run db:migrate:local
```

4. Start development:

```bash
bun run dev
```

- Web: [http://localhost:3001](http://localhost:3001)
- API: [http://localhost:8787](http://localhost:8787)

## Available Scripts

| Script | Description |
|--------|-------------|
| `bun run dev` | Start all apps in development mode |
| `bun run build` | Build all apps |
| `bun run dev:web` | Start web app only |
| `bun run dev:server` | Start API server only (Wrangler runs with Node.js) |
| `bun run check-types` | TypeScript type check of every workspace, `scripts/`, and `testing/`, tests included |
| `bun run check:rules` | Run deterministic project-rule checks |
| `bun run db:generate` | Generate migration files |
| `bun run db:migrate:local` | Apply migrations to the local D1 database |
| `bun run db:migrate:remote` | Apply migrations to the remote D1 database |
| `bun run db:studio` | Open Drizzle Studio |
| `bun run lint` | Lint & format check (Ultracite) |
| `bun run fix` | Auto-fix linting and formatting |
| `bun run test` | Run all Vitest projects, including D1 integration |
| `bun run test:watch` | Run Vitest in watch mode |

### Testing documentation

- [Run guide (Japanese)](docs/testing-environment.ja.md): setup, scoped commands and failure diagnostics.
- [Testing rules](.claude/rules/testing.md): admission, mock boundaries and deletion decisions.
- [Testing and tooling](docs/design/testing-and-tooling.md): runners, D1 rationale, fixtures and CI mechanics.

## Deployment

The project deploys to **Cloudflare Workers** (API) + **Cloudflare Pages** (Web) + **Cloudflare D1** (DB).

- **Preview**: Isolated Worker and D1 per PR, plus a PR branch deployment in the shared Pages project
- **Dev**: Stable URLs with a D1 database recreated on each deployment; triggered by pushes to `dev` or manual dispatch
- **Production**: Dispatched by `release.yml` when a release PR merges, or manually; the owner approves each run in the `production` environment

See [docs/deploy.md](docs/deploy.md) for detailed setup instructions.

## Design Documentation

Domain design decisions and invariants (data integrity, sessions, statistics, MCP/OAuth, and more) are documented in [docs/design/](docs/design/README.md).
