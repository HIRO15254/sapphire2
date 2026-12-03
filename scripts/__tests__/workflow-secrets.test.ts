import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
	run?: string;
	uses?: string;
	with?: Record<string, unknown>;
}

interface Job {
	env?: Record<string, unknown>;
	secrets?: unknown;
	steps?: Step[];
	uses?: string;
}

interface Workflow {
	env?: Record<string, unknown>;
	jobs: Record<string, Job>;
	on: unknown;
}

const WORKFLOW_DIR = new URL("../../.github/workflows/", import.meta.url);
const WORKFLOW_FILE = /\.ya?ml$/u;
const EXPRESSION = /\$\{\{(?<body>.*?)\}\}/gsu;
const EXPRESSION_START = /\$\{\{/u;
const SECRET_REFERENCE =
	/\bsecrets\s*(?:\.\s*(?<dotted>[A-Za-z_][A-Za-z0-9_]*)|\[\s*['"](?<bracketed>[^'"]+)['"]\s*\])/gu;
const BASE_REF = /github\.event\.pull_request\.base\.(?:ref|sha)/u;

const PR_CODE_JOB_SECRETS: Record<string, readonly string[]> = {
	"pre-merge-review.yml/review": ["CLAUDE_CODE_OAUTH_TOKEN"],
	"preview-deploy.yml/db-migrate": [
		"CLOUDFLARE_API_TOKEN",
		"PREVIEW_LOGIN_EMAIL",
	],
	"preview-deploy.yml/deploy-api": [
		"CLOUDFLARE_API_TOKEN",
		"PREVIEW_BETTER_AUTH_SECRET",
		"PREVIEW_DISCORD_CLIENT_ID",
		"PREVIEW_DISCORD_CLIENT_SECRET",
		"PREVIEW_GOOGLE_CLIENT_ID",
		"PREVIEW_GOOGLE_CLIENT_SECRET",
		"PREVIEW_GOOGLE_MAPS_API_KEY",
		"PREVIEW_OPENAI_API_KEY",
	],
	"preview-deploy.yml/deploy-web": [
		"CLOUDFLARE_API_TOKEN",
		"GITHUB_TOKEN",
		"PREVIEW_LOGIN_EMAIL",
		"PREVIEW_LOGIN_PASSWORD",
	],
};

const workflows = readdirSync(WORKFLOW_DIR)
	.filter((name) => WORKFLOW_FILE.test(name))
	.map((name) => ({
		name,
		workflow: parse(
			readFileSync(new URL(name, WORKFLOW_DIR), "utf8")
		) as Workflow,
	}));

const jobs = workflows.flatMap(({ name, workflow }) =>
	Object.entries(workflow.jobs).map(([id, job]) => ({
		job,
		key: `${name}/${id}`,
		workflow,
	}))
);

function strings(value: unknown): string[] {
	if (typeof value === "string") {
		return [value];
	}
	if (value && typeof value === "object") {
		return Object.values(value).flatMap(strings);
	}
	return [];
}

function secretsIn(value: unknown): string[] {
	const names = strings(value).flatMap((text) =>
		[...text.matchAll(EXPRESSION)].flatMap((expression) =>
			[...(expression.groups?.body ?? "").matchAll(SECRET_REFERENCE)].map(
				(match) => match.groups?.dotted ?? match.groups?.bracketed ?? ""
			)
		)
	);
	return [...new Set(names)].sort();
}

function events(on: unknown): string[] {
	if (typeof on === "string") {
		return [on];
	}
	if (Array.isArray(on)) {
		return on.filter((event): event is string => typeof event === "string");
	}
	return on && typeof on === "object" ? Object.keys(on) : [];
}

function runsPrCode(workflow: Workflow, job: Job): boolean {
	const triggers = events(workflow.on);
	if (triggers.includes("pull_request") && job.uses) {
		return true;
	}
	return (job.steps ?? []).some((step) => {
		if (!step.uses?.startsWith("actions/checkout")) {
			return false;
		}
		const ref = step.with?.ref;
		if (
			typeof ref === "string" &&
			(BASE_REF.test(ref) || !EXPRESSION_START.test(ref))
		) {
			return false;
		}
		return (
			triggers.includes("pull_request") ||
			(triggers.includes("pull_request_target") && ref !== undefined)
		);
	});
}

describe("workflow secret scope (C-CI-SECRET-SCOPE)", () => {
	it("keeps secrets out of workflow-level and job-level env", () => {
		const leaks = [
			...workflows
				.filter(({ workflow }) => secretsIn(workflow.env).length > 0)
				.map(({ name }) => name),
			...jobs
				.filter(({ job }) => secretsIn(job.env).length > 0)
				.map(({ key }) => key),
		];
		expect(leaks).toEqual([]);
	});

	it("never expands a secret into the source of a run script", () => {
		const expanded = jobs.flatMap(({ job, key }) =>
			(job.steps ?? [])
				.filter((step) => secretsIn(step.run).length > 0)
				.map((step) => `${key}: ${secretsIn(step.run).join(", ")}`)
		);
		expect(expanded).toEqual([]);
	});

	it("gives a job that runs PR code only the secrets listed for it", () => {
		const prCodeJobs = jobs.filter(({ job, workflow }) =>
			runsPrCode(workflow, job)
		);
		expect(prCodeJobs.map(({ key }) => key)).toEqual(
			expect.arrayContaining(Object.keys(PR_CODE_JOB_SECRETS))
		);
		const unlisted = prCodeJobs.flatMap(({ job, key }) => {
			const allowed = PR_CODE_JOB_SECRETS[key] ?? [];
			const held = job.secrets === "inherit" ? ["inherit"] : [];
			return [...held, ...secretsIn(job)]
				.filter((secret) => !allowed.includes(secret))
				.map((secret) => `${key}: ${secret}`);
		});
		expect(unlisted).toEqual([]);
	});
});
