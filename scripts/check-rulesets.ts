import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Json =
	| boolean
	| null
	| number
	| string
	| Json[]
	| { [key: string]: Json };

interface JsonObject {
	[key: string]: Json;
}

export interface RulesetFile {
	expected: JsonObject;
	name: string;
}

export interface LiveRuleset {
	detail: JsonObject;
	name: string;
}

const RULESETS_DIR = fileURLToPath(
	new URL("../.github/rulesets/", import.meta.url)
);

export const REPOSITORY_SETTINGS: JsonObject = {
	allow_auto_merge: false,
	allow_merge_commit: true,
	allow_rebase_merge: false,
	allow_squash_merge: false,
	delete_branch_on_merge: true,
};

export const PRODUCTION_ENVIRONMENT = "production";

function isObject(value: Json | undefined): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function diffJson(
	expected: Json,
	live: Json | undefined,
	path: string
): string[] {
	if (Array.isArray(expected)) {
		if (!Array.isArray(live)) {
			return [`${path}: expected an array, found ${JSON.stringify(live)}`];
		}
		const unmatched = [...live];
		const missing = expected.filter((item) => {
			const index = unmatched.findIndex(
				(candidate) => diffJson(item, candidate, path).length === 0
			);
			if (index === -1) {
				return true;
			}
			unmatched.splice(index, 1);
			return false;
		});
		return missing.length === 0 && unmatched.length === 0
			? []
			: [
					`${path}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(live)}`,
				];
	}
	if (isObject(expected)) {
		if (!isObject(live)) {
			return [`${path}: expected an object, found ${JSON.stringify(live)}`];
		}
		return Object.entries(expected).flatMap(([key, value]) =>
			diffJson(value, live[key], `${path}.${key}`)
		);
	}
	return expected === live
		? []
		: [
				`${path}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(live)}`,
			];
}

export function loadRulesetFiles(dir = RULESETS_DIR): RulesetFile[] {
	return readdirSync(dir)
		.filter((file) => file.endsWith(".json"))
		.map((file) => {
			const { name, ...expected } = JSON.parse(
				readFileSync(join(dir, file), "utf8")
			) as JsonObject;
			if (typeof name !== "string") {
				throw new Error(`${file} has no ruleset name`);
			}
			return { expected, name };
		});
}

export function diffRulesets(
	files: RulesetFile[],
	live: LiveRuleset[]
): string[] {
	const fileNames = new Set(files.map((file) => file.name));
	return [
		...files.flatMap((file) => {
			const applied = live.find((ruleset) => ruleset.name === file.name);
			return applied
				? diffJson(file.expected, applied.detail, file.name)
				: [`${file.name}: not applied on GitHub`];
		}),
		...live
			.filter((ruleset) => !fileNames.has(ruleset.name))
			.map(
				(ruleset) =>
					`${ruleset.name}: applied on GitHub but missing from .github/rulesets/`
			),
	];
}

export function diffProductionEnvironment(
	environment: JsonObject | undefined
): string[] {
	if (!environment) {
		return [`environment ${PRODUCTION_ENVIRONMENT}: does not exist`];
	}
	const rules = Array.isArray(environment.protection_rules)
		? environment.protection_rules
		: [];
	const reviewers = rules.find(
		(rule) => isObject(rule) && rule.type === "required_reviewers"
	);
	return [
		...(isObject(reviewers) &&
		Array.isArray(reviewers.reviewers) &&
		reviewers.reviewers.length > 0
			? []
			: [
					`environment ${PRODUCTION_ENVIRONMENT}: no required reviewer approves deployments`,
				]),
		...diffJson(
			false,
			environment.can_admins_bypass,
			`environment ${PRODUCTION_ENVIRONMENT}.can_admins_bypass`
		),
	];
}

function ghApi(path: string): JsonObject | Json[] | undefined {
	try {
		return JSON.parse(
			execFileSync("gh", ["api", path], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "pipe"],
			})
		) as JsonObject | Json[];
	} catch (error) {
		const stderr =
			error instanceof Error && "stderr" in error ? String(error.stderr) : "";
		if (stderr.includes("HTTP 404")) {
			return;
		}
		throw new Error(`gh api ${path} failed: ${stderr.trim()}`, {
			cause: error,
		});
	}
}

function main(): void {
	const summaries = ghApi(
		"repos/{owner}/{repo}/rulesets?per_page=100&includes_parents=false"
	);
	const live = (Array.isArray(summaries) ? summaries : [])
		.filter(isObject)
		.map((summary) => ({
			detail: ghApi(`repos/{owner}/{repo}/rulesets/${summary.id}`),
			name: String(summary.name),
		}))
		.filter((ruleset): ruleset is LiveRuleset => isObject(ruleset.detail));
	const repository = ghApi("repos/{owner}/{repo}");
	const environment = ghApi(
		`repos/{owner}/{repo}/environments/${PRODUCTION_ENVIRONMENT}`
	);
	const differences = [
		...diffRulesets(loadRulesetFiles(), live),
		...diffJson(
			REPOSITORY_SETTINGS,
			isObject(repository) ? repository : undefined,
			"repository"
		),
		...diffProductionEnvironment(
			isObject(environment) ? environment : undefined
		),
	];
	if (differences.length > 0) {
		console.error(
			`GitHub settings differ from the repository:\n${differences.map((line) => `- ${line}`).join("\n")}`
		);
		process.exit(1);
	}
	console.log(
		"Rulesets, merge settings, and the production environment match the repository."
	);
}

if (import.meta.main) {
	main();
}
