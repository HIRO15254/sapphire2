import { readdir, readFile } from "node:fs/promises";
import { dirname, posix } from "node:path";
import { Glob } from "bun";

import { normalizeRulePath } from "./check-rules-path";
import {
	contractCitations,
	contractDeclarations,
	contractProblems,
	describeContractProblem,
	type SourceFile,
	UNTESTED_CONTRACTS,
} from "./contract-ids";
import { workflowPrivilegeProblems } from "./workflow-privilege";

interface Check {
	cwd?: string;
	excludeLine?: RegExp;
	excludePath?: RegExp;
	globs: string[];
	name: string;
	pattern: RegExp;
	rule: string;
}

const IGNORED_DIRS =
	/(?:^|\/)(?:node_modules|dist|\.wrangler|coverage|\.git)\//u;

const CHECKS: Check[] = [
	{
		globs: ["AGENTS.md", "CLAUDE.md"],
		name: "Japanese text in agent rule files — write rules in English",
		pattern: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
		rule: "AGENTS.md (Communication)",
	},
	{
		cwd: ".claude/rules",
		globs: ["**/*.md"],
		name: "Japanese text in agent rule files — write rules in English",
		pattern: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
		rule: "AGENTS.md (Communication)",
	},
	{
		globs: ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"],
		name: 'named zod import — use `import z from "zod"`',
		pattern: /import \{ z \} from "zod"/u,
		rule: "AGENTS.md (Vite bundler breaks the namespace import)",
	},
	{
		globs: ["apps/web/src/**/*.{ts,tsx}"],
		name: "lucide-react import — use @tabler/icons-react",
		pattern: /from "lucide-react"|require\("lucide-react"\)/u,
		rule: ".claude/rules/web-ui.md",
	},
	{
		excludeLine: /never hsl/u,
		globs: ["apps/web/src/**/*.{ts,tsx,css}"],
		name: "hsl(var(--token)) — tokens hold complete color values; use var(--token)",
		pattern: /hsl\(var\(/u,
		rule: ".claude/rules/web-theme.md",
	},
	{
		excludePath: /__tests__|\.test\.|shared\/hooks\/use-media-query\.ts$/u,
		globs: ["apps/web/src/**/*.{ts,tsx}"],
		name: "matchMedia outside useMediaQuery — read media queries through shared/hooks/use-media-query.ts",
		pattern: /\bmatchMedia\s*\(/u,
		rule: "docs/design/web-platform.md (SA2-545)",
	},
	{
		excludePath: /__tests__|\.test\.|shared\/hooks\/use-is-desktop\.ts$/u,
		globs: ["apps/web/src/**/*.{ts,tsx}"],
		name: "raw min-width media query — decide the desktop layout with useIsDesktop",
		pattern: /\(\s*min-width\s*:/u,
		rule: "docs/design/web-platform.md (SA2-545)",
	},
	{
		excludePath: /__tests__|\.test\./u,
		globs: ["apps/web/src/**/*.tsx"],
		name: '<input type="number"> — use type="text" inputMode="numeric"',
		pattern: /<[Ii]nput[^>]*type="number"/u,
		rule: ".claude/rules/web-forms.md",
	},
	{
		excludePath: /__tests__|\.test\./u,
		globs: ["apps/web/src/**/*.{ts,tsx}"],
		name: "Number.parseInt in web input handling — validate the whole value with Number()",
		pattern: /Number\.parseInt\(/u,
		rule: ".claude/rules/web-forms.md (SA2-103)",
	},
	{
		excludePath: /__tests__|\.test\.tsx$|[\\/]use-[^\\/]*\.tsx$/u,
		globs: [
			"apps/web/src/**/components/**/*.tsx",
			"apps/web/src/**/pages/**/*.tsx",
			"apps/web/src/routes/**/*.tsx",
		],
		name: "React/library hooks called directly in a component file — move into a use-*.ts hook",
		pattern:
			/\b(?:useState|useEffect|useMemo|useRef|useCallback|useForm|useQuery|useMutation|useQueryClient|useReducer|useDeferredValue|useTransition|useLayoutEffect|useIsMutating)\b/u,
		rule: ".claude/rules/web-hooks-separation.md",
	},
	{
		excludePath: /__tests__|\.test\./u,
		globs: ["apps/web/src/features/**/*.{ts,tsx}"],
		name: "raw queryClient cache write in a feature — use optimistic-update helpers",
		pattern: /queryClient\.(?:setQueryData|setQueriesData)\b/u,
		rule: ".claude/rules/web-data-fetching.md (SA2-162)",
	},
	{
		excludePath: /__tests__|\.test\.|shared\/lib\/session\.ts$/u,
		globs: ["apps/web/src/**/*.{ts,tsx}"],
		name: "session read outside shared/lib/session.ts — use resolveSession or sessionQueryOptions",
		pattern: /authClient\s*\.\s*(?:getSession|useSession)\b/u,
		rule: "docs/design/web-platform.md (Session resolution, SA2-477)",
	},
	{
		globs: ["apps/web/src/routes/**/*.{ts,tsx}"],
		name: "navigator.onLine in a route — decide from the session outcome, not the network flag",
		pattern: /navigator\s*\.\s*onLine\b/u,
		rule: "docs/design/web-platform.md (Session resolution, SA2-495)",
	},
	{
		excludePath: /__tests__|\.test\.|login-continuation\.ts$/u,
		globs: [
			"apps/web/src/routes/login.tsx",
			"apps/web/src/features/auth/**/*.{ts,tsx}",
		],
		name: "login query read outside login-continuation.ts — read the raw browser query there",
		pattern: /\buseSearch\s*\(|\blocation\s*\.\s*search\b/u,
		rule: "docs/design/mcp-and-oauth.md (Web login continuation, SA2-517)",
	},
	{
		excludePath: /__tests__|\.test\./u,
		globs: ["packages/api/src/**/*.ts"],
		name: "play-event append pre-read — allocate order inside the INSERT",
		pattern:
			/max\s*\(\s*playEvent\.sortOrder\s*\)|orderBy\(desc\(playEvent\.sortOrder\)\)[\s\S]{0,300}\+\s*1|nextAppendSortOrder(?!Sql)\s*\(/u,
		rule: ".claude/rules/api-data-integrity.md (SA2-196)",
	},
	{
		excludePath: /__tests__|\.test\.|routers\/mcp-connection\.ts$/u,
		globs: [
			"packages/api/src/routers/**/*.ts",
			"packages/api/src/services/**/*.ts",
		],
		name: "raw batch in a write path — use runGuardedBatch or guardedBatch so guard and FK failures become CONFLICT",
		pattern: /\bdb\.batch\s*\(|\brunBatch\s*\(/u,
		rule: ".claude/rules/api-data-integrity.md (SA2-526)",
	},
	{
		excludePath: /__tests__|\.test\./u,
		globs: [
			"packages/api/src/routers/**/*.ts",
			"packages/api/src/services/**/*.ts",
		],
		name: "event time stamped from the server clock — default it with eventInstant so it never precedes the play's events",
		pattern: /\boccurredAt\s*(?::|\?\?)\s*(?:new Date\(|(?:write\.)?now\b)/u,
		rule: "docs/design/api.md (event times, SA2-493)",
	},
	{
		excludePath:
			/packages\/api\/src\/ai\/models\.ts$|scripts\/audit-run\.ts$|scripts\/__tests__\/audit-run\.test\.ts$/u,
		globs: [
			"apps/**/*.{ts,tsx}",
			"packages/**/*.{ts,tsx}",
			"scripts/**/*.{ts,tsx}",
		],
		name: "inline OpenAI model id — import it from packages/api/src/ai/models.ts",
		pattern: /["'`]gpt-[\dA-Za-z._-]+["'`]/u,
		rule: ".claude/rules/ai-models.md",
	},
	{
		excludePath: /__tests__|\.test\./u,
		globs: ["packages/mcp/src/**/*.ts"],
		name: "direct DB access in the MCP tool layer — go through appRouter.createCaller",
		pattern: /from "drizzle-orm|from "@sapphire2\/db/u,
		rule: ".claude/rules/mcp-tools.md",
	},
	{
		excludePath: /routeTree\.gen\.ts$/u,
		globs: [
			"apps/**/*.{ts,tsx}",
			"packages/**/*.{ts,tsx}",
			"scripts/**/*.{ts,tsx}",
		],
		name: "comment divider / banner line — comments are near-zero, delete it",
		pattern: /^\s*(?:\{?\/\*+|\/{2,}|\*)\s*\S*[-=*#_~─═]{4,}/mu,
		rule: ".claude/rules/comments.md",
	},
	{
		cwd: ".github",
		globs: ["workflows/*.yml", "workflows/*.yaml"],
		name: "GitHub pull-request head ref assigned inside a run script — pass it through step env",
		pattern:
			/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*["']?\$\{\{\s*github\.event\.pull_request\.head\.ref\s*\}\}["']?\s*$/mu,
		rule: "GitHub Actions shell-injection prevention",
	},
];

let failed = false;

for (const check of CHECKS) {
	const hits: string[] = [];
	const seen = new Set<string>();
	for (const glob of check.globs) {
		const cwd = check.cwd ?? ".";
		// biome-ignore lint/performance/noAwaitInLoops: Sequential scans preserve deduplication and diagnostic order.
		for await (const scannedPath of new Glob(glob).scan(cwd)) {
			const path = normalizeRulePath(
				cwd === "." ? scannedPath : `${cwd}/${scannedPath}`
			);
			if (
				seen.has(path) ||
				IGNORED_DIRS.test(path) ||
				check.excludePath?.test(path)
			) {
				continue;
			}
			seen.add(path);
			const text = await readFile(path, "utf8");
			if (!check.pattern.test(text)) {
				continue;
			}
			const hitsBefore = hits.length;
			let anyLineMatched = false;
			const lines = text.split("\n");
			for (const [i, line] of lines.entries()) {
				if (!check.pattern.test(line)) {
					continue;
				}
				anyLineMatched = true;
				if (!check.excludeLine?.test(line)) {
					hits.push(`${path}:${i + 1}: ${line.trim()}`);
				}
			}
			if (hits.length === hitsBefore && !anyLineMatched) {
				hits.push(`${path}: (multiline match)`);
			}
		}
	}
	if (hits.length > 0) {
		failed = true;
		console.error(`\ncheck-rules FAIL: ${check.name}`);
		console.error(`  rule: ${check.rule}`);
		for (const hit of hits) {
			console.error(`  ${hit}`);
		}
	}
}

const FEATURE_ROOT = "apps/web/src/features";
const FEATURE_DEPENDENCIES: Record<string, string[]> = {
	assets: [],
	auth: [],
	games: [],
	home: [],
	more: [],
	settings: ["assets", "update-notes"],
	"update-notes": [],
};
const featureHits: string[] = [];
const featureDirs = await readdir(FEATURE_ROOT, { withFileTypes: true });
for (const entry of featureDirs) {
	if (entry.isDirectory() && !(entry.name in FEATURE_DEPENDENCIES)) {
		featureHits.push(`${FEATURE_ROOT}/${entry.name}: feature is not declared`);
	}
}
const visiting = new Set<string>();
const visited = new Set<string>();
function visitFeature(feature: string) {
	if (visiting.has(feature)) {
		featureHits.push(`${feature}: feature dependency cycle`);
		return;
	}
	if (visited.has(feature)) {
		return;
	}
	visiting.add(feature);
	for (const dependency of FEATURE_DEPENDENCIES[feature] ?? []) {
		if (dependency in FEATURE_DEPENDENCIES) {
			visitFeature(dependency);
		} else {
			featureHits.push(`${feature}: undeclared dependency ${dependency}`);
		}
	}
	visiting.delete(feature);
	visited.add(feature);
}
for (const feature of Object.keys(FEATURE_DEPENDENCIES)) {
	visitFeature(feature);
}
for await (const scannedPath of new Glob("apps/web/src/**/*.{ts,tsx}").scan(
	"."
)) {
	const path = normalizeRulePath(scannedPath);
	const sourceFeature = /^apps\/web\/src\/features\/(?<feature>[^/]+)\//u.exec(
		path
	)?.groups?.feature;
	const restricted =
		/^apps\/web\/src\/(?:shared|utils|lib)\//u.test(path) &&
		!path.startsWith("apps/web/src/shared/components/authenticated-shell/");
	if (!(sourceFeature || restricted)) {
		continue;
	}
	const text = await readFile(path, "utf8");
	const imports =
		/\b(?:import|export)\s+(?:type\s+)?(?:[^"'();]*?\s+from\s*)?["'](?<staticImport>[^"']+)["']|\b(?:import|require)\s*\(\s*["'](?<dynamicImport>[^"']+)["']/gu;
	for (const match of text.matchAll(imports)) {
		const value = match.groups?.staticImport ?? match.groups?.dynamicImport;
		if (value === undefined) {
			continue;
		}
		let target = "";
		if (value.startsWith("@/")) {
			target = posix.normalize(`apps/web/src/${value.slice(2)}`);
		} else if (value.startsWith(".")) {
			target = posix.normalize(
				posix.join(dirname(path).replaceAll("\\", "/"), value)
			);
		}
		const destination =
			/^apps\/web\/src\/features\/(?<feature>[^/]+)(?:\/|$)/u.exec(target)
				?.groups?.feature;
		if (
			destination &&
			(restricted ||
				(sourceFeature !== destination &&
					!FEATURE_DEPENDENCIES[sourceFeature ?? ""]?.includes(destination)))
		) {
			const line = text.slice(0, match.index).split("\n").length;
			featureHits.push(`${path}:${line}: forbidden feature import ${value}`);
		}
	}
}
if (featureHits.length > 0) {
	failed = true;
	console.error("\ncheck-rules FAIL: feature dependency DAG");
	console.error("  rule: .claude/rules/web-architecture.md");
	for (const hit of featureHits) {
		console.error(`  ${hit}`);
	}
}

const MOCK_BOUNDARY_GLOB = "apps/web/src/**/*.{ts,tsx}";
const MOCK_BOUNDARY_TEST_PATH = /__tests__\/|\.test\.tsx?$/u;
const MOCK_BOUNDARY_PATTERN =
	/vi\.(?:mock|doMock)\(\s*["'`](?:[^"'`]*\/ui\/|vaul["'`]|@tanstack\/(?:react-)?query[\w-]*["'`])|as\s+unknown\s+as\s+QueryClient\b/gu;
const MOCK_BOUNDARY_ALLOWLIST = new Set([
	"apps/web/src/__tests__/authenticated-shell.test.tsx",
	"apps/web/src/utils/__tests__/optimistic-update.test.ts",
]);

const mockBoundaryHits: string[] = [];
const allowlistedViolations = new Set<string>();
for await (const scannedPath of new Glob(MOCK_BOUNDARY_GLOB).scan(".")) {
	const path = normalizeRulePath(scannedPath);
	if (IGNORED_DIRS.test(path) || !MOCK_BOUNDARY_TEST_PATH.test(path)) {
		continue;
	}
	const text = await readFile(path, "utf8");
	const matches = [...text.matchAll(MOCK_BOUNDARY_PATTERN)];
	if (matches.length === 0) {
		continue;
	}
	if (MOCK_BOUNDARY_ALLOWLIST.has(path)) {
		allowlistedViolations.add(path);
		continue;
	}
	const lines = text.split("\n");
	for (const match of matches) {
		const line = text.slice(0, match.index).split("\n").length;
		mockBoundaryHits.push(`${path}:${line}: ${lines[line - 1]?.trim()}`);
	}
}
for (const path of MOCK_BOUNDARY_ALLOWLIST) {
	if (!allowlistedViolations.has(path)) {
		mockBoundaryHits.push(
			`${path}: no longer fakes a primitive or the QueryClient — remove it from MOCK_BOUNDARY_ALLOWLIST`
		);
	}
}

if (mockBoundaryHits.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: test fakes a Cryst primitive, vaul, or the QueryClient — render the real component and use createTestQueryClient()"
	);
	console.error(
		"  rule: .claude/rules/testing.md (Verification Layers and Mock Boundaries)"
	);
	for (const hit of mockBoundaryHits) {
		console.error(`  ${hit}`);
	}
}

const SESSION_ENTRY_GLOB = "apps/web/src/**/*.{ts,tsx}";
const SESSION_ENTRY_CALL = /authClient\s*\.\s*(?:signIn|signUp)\b/u;
const LOGIN_CONTINUATION_IMPORT = /features\/auth\/utils\/login-continuation/u;
const LOGIN_CONTINUATION_SELF = /login-continuation\.ts$/u;
const unguardedEntries: string[] = [];

for await (const scannedPath of new Glob(SESSION_ENTRY_GLOB).scan(".")) {
	const path = normalizeRulePath(scannedPath);
	if (
		IGNORED_DIRS.test(path) ||
		LOGIN_CONTINUATION_SELF.test(path) ||
		/__tests__|\.test\./u.test(path)
	) {
		continue;
	}
	const text = await readFile(path, "utf8");
	if (!SESSION_ENTRY_CALL.test(text)) {
		continue;
	}
	if (!LOGIN_CONTINUATION_IMPORT.test(text)) {
		unguardedEntries.push(
			`${path}: calls authClient.signIn/signUp without importing login-continuation`
		);
	}
}

if (unguardedEntries.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: session entry point drops a pending MCP authorize query"
	);
	console.error(
		"  rule: docs/design/mcp-and-oauth.md (Web login continuation)"
	);
	for (const hit of unguardedEntries) {
		console.error(`  ${hit}`);
	}
}

const AUTH_CLIENT_CALL = /authClient\s*\.\s*[\w$.]+\s*\(/gu;
const AUTH_REQUEST_WRAPPER = /runAuthRequest\s*\(\s*$/u;
const unwrappedAuthCalls: string[] = [];

for await (const scannedPath of new Glob("apps/web/src/**/*.{ts,tsx}").scan(
	"."
)) {
	const path = normalizeRulePath(scannedPath);
	if (
		IGNORED_DIRS.test(path) ||
		path === "apps/web/src/lib/auth-client.ts" ||
		/__tests__|\.test\./u.test(path)
	) {
		continue;
	}
	const text = await readFile(path, "utf8");
	for (const match of text.matchAll(AUTH_CLIENT_CALL)) {
		if (!AUTH_REQUEST_WRAPPER.test(text.slice(0, match.index))) {
			const line = text.slice(0, match.index).split("\n").length;
			unwrappedAuthCalls.push(`${path}:${line}: ${match[0]}`);
		}
	}
}

if (unwrappedAuthCalls.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: authClient call not wrapped in runAuthRequest — error results and rejections go unhandled"
	);
	console.error(
		"  rule: docs/design/web-platform.md (Auth client requests, SA2-505, SA2-536)"
	);
	for (const hit of unwrappedAuthCalls) {
		console.error(`  ${hit}`);
	}
}

const SEED_RESTORE_MARKER = "--file=seed.sql";
const SEED_GUARD_MARKERS: { hint: string; marker: string }[] = [
	{
		hint: "read the live trigger DDL back out of sqlite_master",
		marker: "FROM sqlite_master WHERE type = 'trigger'",
	},
	{ hint: "drop them for the restore", marker: "DROP TRIGGER IF EXISTS" },
	{
		hint: "re-arm from drops-then-creates so it converges from a partial drop",
		marker: "rearm-triggers.sql",
	},
	{
		hint: "re-enable foreign keys with a separate import after the restore",
		marker: "--file=fk-on.sql",
	},
	{
		hint: "verify foreign keys are back on before the stashed migrations",
		marker: '--command="PRAGMA foreign_keys"',
	},
];

const unguardedSeeds: string[] = [];
for await (const scannedPath of new Glob("workflows/*.yml").scan({
	cwd: ".github",
	dot: true,
})) {
	const path = normalizeRulePath(`.github/${scannedPath}`);
	const text = await readFile(path, "utf8");
	if (!text.includes(SEED_RESTORE_MARKER)) {
		continue;
	}
	for (const { marker, hint } of SEED_GUARD_MARKERS) {
		if (!text.includes(marker)) {
			unguardedSeeds.push(`${path}: missing \`${marker}\` — ${hint}`);
		}
	}
}

if (unguardedSeeds.length > 0) {
	failed = true;
	console.error(
		`\ncheck-rules FAIL: D1 seed restore (\`${SEED_RESTORE_MARKER}\`) without the trigger stash or the foreign-key re-enable`
	);
	console.error("  rule: .claude/rules/db-migrations.md");
	for (const hit of unguardedSeeds) {
		console.error(`  ${hit}`);
	}
}

const D1_EXPORT_LINE = /\bd1\s+export\b.*$/gmu;
const SCRUB_SEED_LINE = /\bscripts\/scrub-seed\.ts\b.*$/gmu;
const REDIRECTED_TO_FILE = />\s*[^\s&|;]+\s+2>&1/u;
const IMPORTED_FILE = /--file[= ]["']?(?<file>[^\s"';]+)/gu;
const NON_DATA_IMPORTS = new Set([
	"drop-triggers.sql",
	"fk-on.sql",
	"rearm-triggers.sql",
]);

function flagValue(line: string, flag: string): string | undefined {
	return new RegExp(`--${flag}[= ]["']?(?<value>[^\\s"';]+)`, "u").exec(line)
		?.groups?.value;
}

const unscrubbedSeeds: string[] = [];
for await (const scannedPath of new Glob("workflows/*.{yml,yaml}").scan({
	cwd: ".github",
	dot: true,
})) {
	const path = normalizeRulePath(`.github/${scannedPath}`);
	const text = await readFile(path, "utf8");
	const exports = [...text.matchAll(D1_EXPORT_LINE)].map(([line]) => line);
	if (exports.length === 0) {
		continue;
	}
	const scrubs = [...text.matchAll(SCRUB_SEED_LINE)].map(([line]) => ({
		input: flagValue(line, "input"),
		output: flagValue(line, "output"),
	}));
	for (const line of exports) {
		const output = flagValue(line, "output");
		if (!REDIRECTED_TO_FILE.test(line)) {
			unscrubbedSeeds.push(
				`${path}: \`${line.trim()}\` — wrangler prints a download URL for the raw export; redirect its output to a file with \`> export.log 2>&1\``
			);
		}
		if (output === undefined) {
			unscrubbedSeeds.push(
				`${path}: \`${line.trim()}\` — write the export to a file with --output=`
			);
		} else if (!scrubs.some((scrub) => scrub.input === output)) {
			unscrubbedSeeds.push(
				`${path}: export \`${output}\` is never passed to scripts/scrub-seed.ts --input=`
			);
		}
	}
	const scrubbed = new Set(scrubs.map((scrub) => scrub.output));
	for (const match of text.matchAll(IMPORTED_FILE)) {
		const file = match.groups?.file ?? "";
		if (!(scrubbed.has(file) || NON_DATA_IMPORTS.has(file))) {
			const line = text.slice(0, match.index).split("\n").length;
			unscrubbedSeeds.push(
				`${path}:${line}: imports \`${file}\`, which is not a scripts/scrub-seed.ts --output=`
			);
		}
	}
}

if (unscrubbedSeeds.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: production D1 export logged, or imported without scripts/scrub-seed.ts"
	);
	console.error("  rule: .claude/rules/db-migrations.md (SA2-458)");
	for (const hit of unscrubbedSeeds) {
		console.error(`  ${hit}`);
	}
}

const NON_PRODUCTION_WORKFLOWS = [
	".github/workflows/dev-deploy.yml",
	".github/workflows/preview-cleanup.yml",
	".github/workflows/preview-deploy.yml",
];
const NON_PRODUCTION_SECRET =
	/^(?:PREVIEW_[A-Z0-9_]+|CLOUDFLARE_API_TOKEN|GITHUB_TOKEN)$/u;
const WORKFLOW_EXPRESSION = /\$\{\{[\s\S]*?\}\}/gu;
const SECRETS_ACCESS = /\bsecrets\b(?:\.(?<name>[\w-]+))?/gu;
const INHERITED_SECRETS = /^\s*secrets:\s*inherit\b/gmu;

const productionSecretsInNonProduction: string[] = [];
const nonProductionWorkflowTexts = await Promise.all(
	NON_PRODUCTION_WORKFLOWS.map((path) =>
		readFile(path, "utf8").catch(() => undefined)
	)
);
for (const [i, path] of NON_PRODUCTION_WORKFLOWS.entries()) {
	const text = nonProductionWorkflowTexts[i];
	if (text === undefined) {
		productionSecretsInNonProduction.push(
			`${path}: missing — update NON_PRODUCTION_WORKFLOWS when a non-production workflow is renamed`
		);
		continue;
	}
	for (const expression of text.matchAll(WORKFLOW_EXPRESSION)) {
		for (const access of expression[0].matchAll(SECRETS_ACCESS)) {
			const name = access.groups?.name;
			if (name !== undefined && NON_PRODUCTION_SECRET.test(name)) {
				continue;
			}
			const line = text
				.slice(0, expression.index + access.index)
				.split("\n").length;
			productionSecretsInNonProduction.push(
				name === undefined
					? `${path}:${line}: \`${expression[0]}\` — name each secret as secrets.PREVIEW_<NAME>`
					: `${path}:${line}: secrets.${name} — use the non-production secret PREVIEW_${name}`
			);
		}
	}
	for (const inherit of text.matchAll(INHERITED_SECRETS)) {
		productionSecretsInNonProduction.push(
			`${path}:${text.slice(0, inherit.index).split("\n").length}: \`secrets: inherit\` passes every repository secret — pass the PREVIEW_ ones by name`
		);
	}
}

const privilegeHits: string[] = [];
for (const glob of ["workflows/*.{yml,yaml}", "actions/**/action.{yml,yaml}"]) {
	// biome-ignore lint/performance/noAwaitInLoops: Sequential scans keep the diagnostic order stable.
	for await (const scannedPath of new Glob(glob).scan({
		cwd: ".github",
		dot: true,
	})) {
		const path = normalizeRulePath(`.github/${scannedPath}`);
		privilegeHits.push(
			...workflowPrivilegeProblems({
				path,
				text: await readFile(path, "utf8"),
			})
		);
	}
}

if (productionSecretsInNonProduction.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: preview or dev workflow reads a secret outside the non-production allowlist"
	);
	console.error("  rule: docs/deploy.md (Repository Secrets, SA2-507)");
	for (const hit of productionSecretsInNonProduction) {
		console.error(`  ${hit}`);
	}
}

if (privilegeHits.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: workflow without least privilege — top-level permissions, SHA-pinned actions, and concurrency plus an actor condition on write jobs"
	);
	console.error(
		"  rule: docs/design/testing-and-tooling.md (Workflow privileges, SA2-669)"
	);
	for (const hit of privilegeHits) {
		console.error(`  ${hit}`);
	}
}

const PAID_API_CALL =
	/new OpenAI\(|ctx\.openaiApiKey|ctx\.googleMapsApiKey|places\.googleapis\.com/u;
const UNMETERED_PROCEDURE = /\b(?:protectedProcedure|publicProcedure)\b/u;
const unmeteredPaidCalls: string[] = [];
for await (const scannedPath of new Glob("packages/api/src/**/*.ts").scan(
	"."
)) {
	const path = normalizeRulePath(scannedPath);
	if (
		IGNORED_DIRS.test(path) ||
		/__tests__|__integration__|\.test\./u.test(path)
	) {
		continue;
	}
	const text = await readFile(path, "utf8");
	if (!(PAID_API_CALL.test(text) && UNMETERED_PROCEDURE.test(text))) {
		continue;
	}
	for (const [i, line] of text.split("\n").entries()) {
		if (UNMETERED_PROCEDURE.test(line)) {
			unmeteredPaidCalls.push(`${path}:${i + 1}: ${line.trim()}`);
		}
	}
}

if (unmeteredPaidCalls.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: router calls a billed external API without paidProcedure"
	);
	console.error(
		"  rule: docs/design/ai-extraction.md (Paid API rate limit, SA2-465)"
	);
	for (const hit of unmeteredPaidCalls) {
		console.error(`  ${hit}`);
	}
}

const COMMENT_POLICY_RULE = ".claude/rules/comments.md";
const COMMENT_GLOBS = [
	"apps/**/*.{ts,tsx}",
	"packages/**/*.{ts,tsx}",
	"scripts/**/*.{ts,tsx}",
	"e2e/**/*.{ts,tsx}",
	"testing/**/*.{ts,tsx}",
];
const COMMENT_EXCLUDE_PATH = /routeTree\.gen\.ts$/u;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*\/|\*(?![\w([])|\{\/\*)/u;
const DIRECTIVE_LINE =
	/biome-ignore|@ts-expect-error|@ts-nocheck|@__PURE__|^\s*\/\/\/\s*<reference\b/u;
const NOTE_MARKER_START = /^\s*\/\/\s*NOTE\((?:ops|rule)\):\s*\S/u;
const LINE_COMMENT_START = /^\s*\/\//u;

const commentHits: string[] = [];
const commentSeen = new Set<string>();
for (const glob of COMMENT_GLOBS) {
	// biome-ignore lint/performance/noAwaitInLoops: Sequential scans preserve deduplication and diagnostic order.
	for await (const scannedPath of new Glob(glob).scan(".")) {
		const path = normalizeRulePath(scannedPath);
		if (
			commentSeen.has(path) ||
			IGNORED_DIRS.test(path) ||
			COMMENT_EXCLUDE_PATH.test(path)
		) {
			continue;
		}
		commentSeen.add(path);
		const text = await readFile(path, "utf8");
		let inNoteRun = false;
		for (const [i, line] of text.split("\n").entries()) {
			if (NOTE_MARKER_START.test(line)) {
				inNoteRun = true;
				continue;
			}
			if (inNoteRun && LINE_COMMENT_START.test(line)) {
				continue;
			}
			inNoteRun = false;
			if (COMMENT_LINE.test(line) && !DIRECTIVE_LINE.test(line)) {
				commentHits.push(`${path}:${i + 1}: ${line.trim()}`);
			}
		}
	}
}

if (commentHits.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: non-whitelisted comment — knowledge belongs in docs/design/ or .claude/rules/"
	);
	console.error(`  rule: ${COMMENT_POLICY_RULE}`);
	for (const hit of commentHits) {
		console.error(`  ${hit}`);
	}
}

async function readSources(glob: string): Promise<SourceFile[]> {
	const files: SourceFile[] = [];
	for await (const scannedPath of new Glob(glob).scan(".")) {
		const path = normalizeRulePath(scannedPath);
		if (!IGNORED_DIRS.test(path)) {
			files.push({ path, text: await readFile(path, "utf8") });
		}
	}
	return files;
}

const contractHits = contractProblems(
	contractDeclarations(await readSources("docs/design/**/*.md")),
	contractCitations(
		await readSources(
			"{apps,packages,scripts,testing,e2e}/**/*.{test,spec}.{ts,tsx}"
		)
	),
	UNTESTED_CONTRACTS
).map(describeContractProblem);

if (contractHits.length > 0) {
	failed = true;
	console.error(
		"\ncheck-rules FAIL: documented contract ID without a test that cites it"
	);
	console.error("  rule: .claude/rules/testing.md (Contract IDs, SA2-602)");
	for (const hit of contractHits) {
		console.error(`  ${hit}`);
	}
}

if (failed) {
	process.exit(1);
}
console.log("check-rules: all checks passed");
