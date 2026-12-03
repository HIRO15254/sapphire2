import { describe, expect, it } from "vitest";
import { workflowPrivilegeProblems } from "../workflow-privilege";

const SHA = "fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09";

function problems(text: string) {
	return workflowPrivilegeProblems({ path: "w.yml", text });
}

describe("workflow least privilege (C-CI-LEAST-PRIVILEGE)", () => {
	it("rejects a workflow without top-level permissions", () => {
		expect(
			problems(
				"on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n"
			)
		).toEqual([expect.stringContaining("no top-level `permissions`")]);
	});

	it("rejects an action pinned to a tag in a step, a reusable workflow or a composite action, and accepts a SHA or a local path", () => {
		expect(
			problems(`on: push
permissions:
  contents: read
jobs:
  a:
    uses: org/repo/.github/workflows/x.yml@v1
  b:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/checkout@${SHA} # v5.1.0
      - uses: ./.github/actions/setup
`)
		).toEqual([
			expect.stringContaining("jobs.a uses"),
			expect.stringContaining("jobs.b.steps[0] uses `actions/checkout@v5`"),
		]);
		expect(
			problems(
				"runs:\n  using: composite\n  steps:\n    - uses: oven-sh/setup-bun@v2\n"
			)
		).toEqual([expect.stringContaining("runs.steps[0] uses")]);
	});

	it("rejects a write job that anyone can trigger without concurrency or an actor condition, including write inherited from the workflow", () => {
		expect(
			problems(`on: issue_comment
permissions:
  pull-requests: write
jobs:
  a:
    if: contains(github.event.comment.body, '@claude')
    runs-on: ubuntu-latest
    steps: []
`)
		).toEqual([
			expect.stringContaining("without a job or workflow `concurrency`"),
			expect.stringContaining("restricts neither"),
		]);
		expect(
			problems(`on: pull_request
permissions:
  contents: read
concurrency: review
jobs:
  a:
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps: []
`)
		).toEqual([]);
	});
});
