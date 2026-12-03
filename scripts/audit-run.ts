import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export type AuditAgent = "claude" | "codex";

export interface AuditCommand {
	args: string[];
	command: string;
	input: string;
}

export const AUDIT_CLAUDE_SETTINGS = fileURLToPath(
	new URL("audit-claude-settings.json", import.meta.url)
);

const RUNS: Record<AuditAgent, { args: string[]; command: string }> = {
	claude: {
		args: [
			"-p",
			"--model",
			"opus",
			"--effort",
			"xhigh",
			"--dangerously-skip-permissions",
			"--settings",
			AUDIT_CLAUDE_SETTINGS,
		],
		command: "claude",
	},
	codex: {
		args: [
			"exec",
			"-m",
			"gpt-5.6-sol",
			"-c",
			"model_reasoning_effort=xhigh",
			"--dangerously-bypass-approvals-and-sandbox",
			"-",
		],
		command: "codex",
	},
};

export function isAuditAgent(value: string | undefined): value is AuditAgent {
	return value === "claude" || value === "codex";
}

export function buildAuditCommand(agent: AuditAgent): AuditCommand {
	return {
		...RUNS[agent],
		input: `You are the ${agent} agent. Read and follow .claude/skills/audit/SKILL.md exactly, starting from step 1. Your agent name is ${agent}.\n`,
	};
}

function main(args: string[]): void {
	const [agent] = args.filter((arg) => arg !== "--dry-run");
	if (!isAuditAgent(agent)) {
		console.error("usage: audit-run.ts claude|codex [--dry-run]");
		process.exit(2);
	}
	const run = buildAuditCommand(agent);
	if (args.includes("--dry-run")) {
		console.log([run.command, ...run.args].join(" "));
		console.log(run.input);
		return;
	}
	const result = spawnSync(run.command, run.args, {
		input: run.input,
		shell: process.platform === "win32",
		stdio: ["pipe", "inherit", "inherit"],
	});
	if (result.error) {
		console.error(
			`audit-run: could not start ${run.command}: ${result.error.message}`
		);
	}
	process.exit(result.status ?? 1);
}

if (import.meta.main) {
	main(process.argv.slice(2));
}
