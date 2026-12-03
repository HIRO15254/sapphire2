import type { AppRouter } from "@sapphire2/api/routers/index";
import type { inferRouterInputs } from "@trpc/server";
import z from "zod";
import { parseQuantity } from "@/features/assets/utils/amount";
import { localDateValue } from "@/features/assets/utils/dates";
import { clockTimeOnDay } from "./live-clock";
import { type LiveKind, parseWholeNumber } from "./live-entry";

export type LiveCreateInput = inferRouterInputs<AppRouter>["live"]["create"];

export const NONE = "none";
const MAX_MEMO_LENGTH = 5000;

export interface PaymentRow {
	amount: string;
	assetId: string;
	key: string;
	virtual: boolean;
}

export interface StartValues {
	buyIns: PaymentRow[];
	fees: PaymentRow[];
	initialStack: string;
	kind: LiveKind;
	memo: string;
	ringGameId: string;
	roomId: string;
	startLevel: string;
	time: string;
	tournamentId: string;
}

interface AmountAsset {
	decimals: number;
	id: string;
}

export function startTimeError(time: string, now: Date): string | null {
	const at = clockTimeOnDay(time, now);
	if (!at) {
		return "Enter a time";
	}
	return at.getTime() > now.getTime() ? "Later than now" : null;
}

function rowQuantity(row: PaymentRow, assets: readonly AmountAsset[]) {
	const asset = assets.find((item) => item.id === row.assetId);
	if (!asset) {
		return { error: "Choose an asset", ok: false } as const;
	}
	return parseQuantity(row.amount, asset.decimals);
}

function paymentIssues(
	rows: readonly PaymentRow[],
	assets: readonly AmountAsset[],
	required: boolean
): { index: number; message: string }[] {
	const filled = rows.filter((row) => row.amount.trim() !== "");
	if (required && filled.length === 0) {
		return [{ index: 0, message: "Enter an amount" }];
	}
	return rows.flatMap((row, index) => {
		if (row.amount.trim() === "") {
			return [];
		}
		const parsed = rowQuantity(row, assets);
		return parsed.ok ? [] : [{ index, message: parsed.error }];
	});
}

export function startFormSchema(assets: readonly AmountAsset[]) {
	return z
		.object({
			buyIns: z.array(z.custom<PaymentRow>()),
			fees: z.array(z.custom<PaymentRow>()),
			initialStack: z.string(),
			kind: z.enum(["cash", "tournament"]),
			memo: z.string().max(MAX_MEMO_LENGTH, "Up to 5,000 characters"),
			ringGameId: z.string(),
			roomId: z.string(),
			startLevel: z.string(),
			time: z.string(),
			tournamentId: z.string(),
		})
		.superRefine((value, ctx) => {
			const isCash = value.kind === "cash";
			for (const issue of paymentIssues(value.buyIns, assets, isCash)) {
				ctx.addIssue({
					code: "custom",
					message: issue.message,
					path: ["buyIns", issue.index, "amount"],
				});
			}
			if (!isCash) {
				for (const issue of paymentIssues(value.fees, assets, false)) {
					ctx.addIssue({
						code: "custom",
						message: issue.message,
						path: ["fees", issue.index, "amount"],
					});
				}
				if (
					value.initialStack.trim() &&
					parseWholeNumber(value.initialStack) === null
				) {
					ctx.addIssue({
						code: "custom",
						message: "Whole numbers only",
						path: ["initialStack"],
					});
				}
				const level = parseWholeNumber(value.startLevel);
				if (value.startLevel.trim() && !(level !== null && level >= 1)) {
					ctx.addIssue({
						code: "custom",
						message: "Enter 1 or more",
						path: ["startLevel"],
					});
				}
			}
			const timeError = startTimeError(value.time, new Date());
			if (timeError) {
				ctx.addIssue({ code: "custom", message: timeError, path: ["time"] });
			}
		});
}

function toPayments<Role extends "buy_in" | "fee">(
	rows: readonly PaymentRow[],
	role: Role,
	assets: readonly AmountAsset[]
) {
	return rows.flatMap((row) => {
		const parsed = row.amount.trim() === "" ? null : rowQuantity(row, assets);
		return parsed?.ok
			? [
					{
						assetId: row.assetId,
						effect: row.virtual ? ("virtual" as const) : ("real" as const),
						quantity: parsed.value,
						role,
					},
				]
			: [];
	});
}

export function buildStartInput(
	values: StartValues,
	assets: readonly AmountAsset[],
	now: Date
): LiveCreateInput {
	const startedAt = clockTimeOnDay(values.time, now) ?? now;
	const memo = values.memo.trim();
	const shared = {
		localDate: localDateValue(startedAt),
		memo: memo === "" ? undefined : memo,
		roomId: values.roomId === NONE ? undefined : values.roomId,
		startedAt: Math.floor(startedAt.getTime() / 1000),
	};
	if (values.kind === "cash") {
		return {
			...shared,
			kind: "cash",
			payments: toPayments(values.buyIns, "buy_in", assets),
			ringGameId: values.ringGameId === NONE ? undefined : values.ringGameId,
		};
	}
	return {
		...shared,
		initialStack: parseWholeNumber(values.initialStack) ?? undefined,
		kind: "tournament",
		payments: [
			...toPayments(values.buyIns, "buy_in", assets),
			...toPayments(values.fees, "fee", assets),
		],
		startLevel: parseWholeNumber(values.startLevel) ?? undefined,
		tournamentId:
			values.tournamentId === NONE ? undefined : values.tournamentId,
	};
}
