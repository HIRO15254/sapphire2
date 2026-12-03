import { parse } from "yaml";

export interface WorkflowSource {
	path: string;
	text: string;
}

interface Step {
	uses?: unknown;
}

interface Job {
	concurrency?: unknown;
	if?: unknown;
	permissions?: unknown;
	steps?: Step[];
	uses?: unknown;
}

interface Workflow {
	concurrency?: unknown;
	jobs?: Record<string, Job>;
	on?: unknown;
	permissions?: unknown;
	runs?: { steps?: Step[] };
}

const PINNED_ACTION = /^[^@\s]+@[0-9a-f]{40}$/u;
const LOCAL_ACTION = /^\.\//u;
const TRUSTED_EVENTS = new Set([
	"push",
	"release",
	"schedule",
	"workflow_call",
	"workflow_dispatch",
]);
const ACTOR_CONDITIONS = [
	/github\.event\.pull_request\.head\.repo\.full_name\s*==\s*github\.repository/u,
	/\.author_association\b/u,
	/github\.event\.pull_request\.merged\s*==\s*true/u,
];

function events(on: unknown): string[] {
	if (typeof on === "string") {
		return [on];
	}
	if (Array.isArray(on)) {
		return on.map(String);
	}
	return on && typeof on === "object" ? Object.keys(on) : [];
}

function grantsWrite(permissions: unknown): boolean {
	if (typeof permissions === "string") {
		return permissions === "write-all";
	}
	return (
		permissions !== null &&
		typeof permissions === "object" &&
		Object.values(permissions).includes("write")
	);
}

function unpinned(uses: unknown): boolean {
	return (
		typeof uses === "string" &&
		!LOCAL_ACTION.test(uses) &&
		!PINNED_ACTION.test(uses)
	);
}

function stepProblems(path: string, where: string, steps: Step[] = []) {
	return steps.flatMap((step, index) =>
		unpinned(step.uses)
			? [
					`${path}: ${where}.steps[${index}] uses \`${step.uses}\` — pin it to a 40-character commit SHA`,
				]
			: []
	);
}

export function workflowPrivilegeProblems({
	path,
	text,
}: WorkflowSource): string[] {
	const workflow = (parse(text) ?? {}) as Workflow;
	if (workflow.runs) {
		return stepProblems(path, "runs", workflow.runs.steps);
	}
	const problems: string[] = [];
	if (!("permissions" in workflow)) {
		problems.push(
			`${path}: no top-level \`permissions\` — declare \`contents: read\` and grant more per job`
		);
	}
	const untrustedTrigger = events(workflow.on).some(
		(event) => !TRUSTED_EVENTS.has(event)
	);
	for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
		if (unpinned(job.uses)) {
			problems.push(
				`${path}: jobs.${id} uses \`${job.uses}\` — pin it to a 40-character commit SHA`
			);
		}
		problems.push(...stepProblems(path, `jobs.${id}`, job.steps));
		if (!grantsWrite(job.permissions ?? workflow.permissions)) {
			continue;
		}
		if (!(job.concurrency ?? workflow.concurrency)) {
			problems.push(
				`${path}: jobs.${id} has write permissions without a job or workflow \`concurrency\``
			);
		}
		const condition = typeof job.if === "string" ? job.if : "";
		if (
			untrustedTrigger &&
			!ACTOR_CONDITIONS.some((pattern) => pattern.test(condition))
		) {
			problems.push(
				`${path}: jobs.${id} has write permissions and an event anyone can trigger, but its \`if:\` restricts neither the PR's repository, the author association, nor a merged PR`
			);
		}
	}
	return problems;
}
