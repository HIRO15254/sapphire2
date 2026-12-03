import { describe, expect, it } from "vitest";
import {
	buildStartInput,
	NONE,
	type PaymentRow,
	type StartValues,
	startFormSchema,
	startTimeError,
} from "@/features/live/utils/start-input";

const ASSETS = [
	{ decimals: 0, id: "jpy" },
	{ decimals: 2, id: "usd" },
];

const NOW = new Date(2026, 11, 3, 21, 30, 15);

function row(amount: string, assetId = "jpy", virtual = false): PaymentRow {
	return { amount, assetId, key: `${assetId}-${amount}`, virtual };
}

function values(overrides: Partial<StartValues> = {}): StartValues {
	return {
		buyIns: [row("")],
		fees: [row("")],
		initialStack: "",
		kind: "cash",
		memo: "",
		ringGameId: NONE,
		roomId: NONE,
		startLevel: "",
		time: "21:00",
		tournamentId: NONE,
		...overrides,
	};
}

function issuePaths(input: StartValues) {
	const result = startFormSchema(ASSETS).safeParse(input);
	return result.success
		? []
		: result.error.issues.map((issue) => [issue.path.join("."), issue.message]);
}

describe("buildStartInput", () => {
	it("sends a cash start with the filled buy-in rows, virtual effect and today's start time", () => {
		const input = buildStartInput(
			values({
				buyIns: [row("10,000"), row("", "usd"), row("12.50", "usd", true)],
				memo: "  table 4  ",
				ringGameId: "ring-1",
				roomId: "room-1",
			}),
			ASSETS,
			NOW
		);

		expect(input).toEqual({
			kind: "cash",
			localDate: "2026-12-03",
			memo: "table 4",
			payments: [
				{ assetId: "jpy", effect: "real", quantity: 10_000, role: "buy_in" },
				{ assetId: "usd", effect: "virtual", quantity: 1250, role: "buy_in" },
			],
			ringGameId: "ring-1",
			roomId: "room-1",
			startedAt: Math.floor(new Date(2026, 11, 3, 21, 0).getTime() / 1000),
		});
	});

	it("sends a tournament start with buy-in and fee roles, starting stack and start level", () => {
		const input = buildStartInput(
			values({
				buyIns: [row("1", "jpy")],
				fees: [row("1,000")],
				initialStack: "30,000",
				kind: "tournament",
				startLevel: "3",
				tournamentId: "t-1",
			}),
			ASSETS,
			NOW
		);

		expect(input).toMatchObject({
			initialStack: 30_000,
			kind: "tournament",
			payments: [
				{ quantity: 1, role: "buy_in" },
				{ quantity: 1000, role: "fee" },
			],
			roomId: undefined,
			startLevel: 3,
			tournamentId: "t-1",
		});
	});
});

describe("startFormSchema", () => {
	it("requires a buy-in for a cash game but not for a tournament", () => {
		expect(issuePaths(values())).toEqual([
			["buyIns.0.amount", "Enter an amount"],
		]);
		expect(issuePaths(values({ kind: "tournament" }))).toEqual([]);
	});

	it("rejects amounts finer than the asset allows and non-whole tournament counts", () => {
		expect(
			issuePaths(
				values({
					buyIns: [row("100.5")],
					fees: [row("1.005", "usd")],
					initialStack: "1.5",
					kind: "tournament",
					startLevel: "0",
				})
			)
		).toEqual([
			["buyIns.0.amount", "Whole numbers only"],
			["fees.0.amount", "Up to 2 decimal places"],
			["initialStack", "Whole numbers only"],
			["startLevel", "Enter 1 or more"],
		]);
	});
});

describe("startTimeError", () => {
	it("accepts the current minute and rejects a later or malformed time", () => {
		expect(startTimeError("21:30", NOW)).toBeNull();
		expect(startTimeError("9:05", NOW)).toBeNull();
		expect(startTimeError("21:31", NOW)).toBe("Later than now");
		expect(startTimeError("24:00", NOW)).toBe("Enter a time");
		expect(startTimeError("2130", NOW)).toBe("Enter a time");
	});
});
