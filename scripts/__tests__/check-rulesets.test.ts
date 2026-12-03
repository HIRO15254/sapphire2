import { describe, expect, it } from "vitest";

import {
	diffProductionEnvironment,
	diffRulesets,
	type LiveRuleset,
	loadRulesetFiles,
} from "../check-rulesets";

const files = loadRulesetFiles();

function applied(overrides: { allowedMergeMethods: string[] }): LiveRuleset[] {
	return files.map((file) => {
		const rules = file.expected.rules as { type: string }[];
		return {
			detail: {
				...file.expected,
				_links: { self: { href: "https://api.github.com/x" } },
				current_user_can_bypass: "never",
				id: 1,
				rules: [...rules].reverse().map((rule) =>
					rule.type === "pull_request"
						? {
								parameters: {
									allowed_merge_methods: overrides.allowedMergeMethods,
									automatic_copilot_code_review_enabled: false,
									dismiss_stale_reviews_on_push: false,
									require_code_owner_review: false,
									require_last_push_approval: false,
									required_approving_review_count: 0,
									required_review_thread_resolution: false,
								},
								type: rule.type,
							}
						: rule
				),
				source: "HIRO15254/sapphire2",
				source_type: "Repository",
			},
			name: file.name,
		};
	});
}

describe("diffRulesets", () => {
	it("accepts the committed rulesets as GitHub returns them, with its own metadata and defaults", () => {
		expect(
			diffRulesets(files, applied({ allowedMergeMethods: ["merge"] }))
		).toEqual([]);
	});

	it("reports a live ruleset that lets a PR be squashed into dev or main", () => {
		const differences = diffRulesets(
			files,
			applied({ allowedMergeMethods: ["merge", "squash", "rebase"] })
		);
		expect(differences).toHaveLength(files.length);
		expect(differences.join("\n")).toContain("dev-protect.rules");
	});

	it("reports a ruleset missing on GitHub and one that exists only there", () => {
		const live = applied({ allowedMergeMethods: ["merge"] });
		const differences = diffRulesets(files, [
			...live.slice(1),
			{ detail: {}, name: "hand-made" },
		]);
		expect(differences).toEqual([
			`${files[0]?.name}: not applied on GitHub`,
			"hand-made: applied on GitHub but missing from .github/rulesets/",
		]);
	});
});

describe("diffProductionEnvironment", () => {
	it("reports a production environment that deploys without a reviewer or lets admins bypass", () => {
		expect(
			diffProductionEnvironment({
				can_admins_bypass: true,
				protection_rules: [{ type: "branch_policy" }],
			})
		).toHaveLength(2);
		expect(
			diffProductionEnvironment({
				can_admins_bypass: false,
				protection_rules: [
					{
						reviewers: [{ reviewer: { login: "owner" }, type: "User" }],
						type: "required_reviewers",
					},
				],
			})
		).toEqual([]);
	});
});
