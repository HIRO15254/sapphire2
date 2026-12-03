import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
	"continue-on-error"?: boolean;
	env?: Record<string, string>;
	run?: string;
	uses?: string;
	with?: Record<string, unknown>;
}

interface Job {
	if?: string;
	needs?: string[] | string;
	outputs?: Record<string, string>;
	permissions?: Record<string, string>;
	steps: Step[];
}

const workflow = parse(
	readFileSync(
		new URL("../../.github/workflows/pre-merge-review.yml", import.meta.url),
		"utf8"
	)
) as { permissions: Record<string, string>; jobs: Record<string, Job> };

const resolver = Object.entries(workflow.jobs).find(([, job]) =>
	job.steps.some((step) => step.run?.includes("resolveReviewThread"))
);

const REVIEW_SCRIPT = /\bscripts\/review-[\w-]+\.ts\b/u;
const BASE_REF = /^\$\{\{\s*github\.event\.pull_request\.base\.ref\s*\}\}$/u;
const DECISION_OUTPUT =
	/needs\.(?<job>[\w-]+)\.outputs\.(?:round|trailer|published)\b/gu;

function runsOnlyBaseCode(job: Job): boolean {
	const checkouts = job.steps.filter((step) =>
		step.uses?.startsWith("actions/checkout")
	);
	return (
		checkouts.length > 0 &&
		checkouts.every((step) => BASE_REF.test(String(step.with?.ref ?? ""))) &&
		job.steps.every((step) => !step.run?.includes("bun install"))
	);
}

function strings(value: unknown): string[] {
	if (typeof value === "string") {
		return [value];
	}
	if (value && typeof value === "object") {
		return Object.values(value).flatMap(strings);
	}
	return [];
}

describe("review decision inputs (C-REVIEW-TRUSTED-INPUT)", () => {
	it("runs every review script in a job that checks out only the base branch and installs nothing", () => {
		const scriptJobs = Object.entries(workflow.jobs).filter(([, job]) =>
			job.steps.some((step) => REVIEW_SCRIPT.test(step.run ?? ""))
		);
		expect(scriptJobs.map(([id]) => id)).toEqual(
			expect.arrayContaining(["gate", "outcome"])
		);
		expect(
			scriptJobs.filter(([, job]) => !runsOnlyBaseCode(job)).map(([id]) => id)
		).toEqual([]);
	});

	it("takes the round, the trailer and the published flag only from such jobs", () => {
		const sources = new Set(
			strings(workflow.jobs).flatMap((text) =>
				[...text.matchAll(DECISION_OUTPUT)].map(
					(match) => match.groups?.job ?? ""
				)
			)
		);
		expect(sources.size).toBeGreaterThan(0);
		expect(
			[...sources].filter((id) => {
				const job = workflow.jobs[id];
				return !(job && runsOnlyBaseCode(job));
			})
		).toEqual([]);
	});
});

describe("review workflow token permissions", () => {
	it("grants both required write permissions to thread resolution", () => {
		expect(resolver).toBeDefined();
		const permissions = resolver?.[1].permissions ?? workflow.permissions;
		expect(permissions.contents).toBe("write");
		expect(permissions["pull-requests"]).toBe("write");
	});

	it("keeps contents write out of the job executing PR code and the reviewer", () => {
		const { review } = workflow.jobs;
		if (!review) {
			throw new Error("Expected the review job");
		}
		expect((review.permissions ?? workflow.permissions).contents).toBe("read");
		expect(resolver?.[0]).not.toBe("review");
		expect(resolver?.[1].steps.every((step) => !step.uses)).toBe(true);
	});

	it("finishes thread resolution before checking unresolved threads for auto-merge", () => {
		const { outcome } = workflow.jobs;
		if (!outcome) {
			throw new Error("Expected the outcome job");
		}
		expect(outcome.needs).toContain(resolver?.[0]);
	});

	it("resolves only a published successful review on a same-repository PR", () => {
		expect(resolver?.[1].needs).toContain("result");
		expect(resolver?.[1].if).toContain("needs.review.result == 'success'");
		expect(resolver?.[1].if).toContain(
			"needs.result.outputs.published == 'true'"
		);
		expect(resolver?.[1].if).toContain(
			"github.event.pull_request.head.repo.full_name == github.repository"
		);
		const step = resolver?.[1].steps.find((entry) =>
			entry.run?.includes("resolveReviewThread")
		);
		expect(step?.env?.TRAILER).toContain("needs.result.outputs.trailer");
	});

	it("preserves review outcome reporting if resolution fails or is skipped", () => {
		const { outcome } = workflow.jobs;
		if (!outcome) {
			throw new Error("Expected the outcome job");
		}
		const step = resolver?.[1].steps.find((entry) =>
			entry.run?.includes("resolveReviewThread")
		);
		expect(step?.["continue-on-error"]).toBe(true);
		expect(outcome.if).toContain("!cancelled()");
		expect(outcome.if).not.toContain("success()");
	});
});
