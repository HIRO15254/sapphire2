import { useForm } from "@tanstack/react-form";
import type { ChangeEvent, FormEvent } from "react";
import z from "zod";
import { useRecordStack } from "@/features/live/hooks/use-live-mutations";
import {
	type LiveKind,
	parseWholeNumber,
} from "@/features/live/utils/live-entry";
import { firstError } from "@/shared/lib/form-errors";
import { formatNumber } from "@/utils/format-number";

export interface StackQuickInputValues {
	remainingPlayers: number | null;
	stack: number | null;
	totalEntries: number | null;
}

interface UseStackQuickInputOptions extends StackQuickInputValues {
	entryId: string;
	kind: LiveKind;
}

const schema = z
	.object({ left: z.string(), stack: z.string(), total: z.string() })
	.superRefine((value, ctx) => {
		if (value.stack.trim() === "") {
			ctx.addIssue({
				code: "custom",
				message: "Enter a stack",
				path: ["stack"],
			});
		} else if (parseWholeNumber(value.stack) === null) {
			ctx.addIssue({
				code: "custom",
				message: "Whole numbers only",
				path: ["stack"],
			});
		}
		for (const key of ["left", "total"] as const) {
			const count = parseWholeNumber(value[key]);
			if (value[key].trim() !== "" && !(count !== null && count >= 1)) {
				ctx.addIssue({
					code: "custom",
					message: "Enter 1 or more",
					path: [key],
				});
			}
		}
	});

export function selectQuickError(state: {
	fieldMeta: Partial<Record<string, { errors: readonly unknown[] }>>;
}): string | undefined {
	return firstError(
		Object.values(state.fieldMeta).flatMap((meta) => meta?.errors ?? [])
	);
}

function countInput(value: number | null): string {
	return value === null ? "" : String(value);
}

export function useStackQuickInput({
	entryId,
	kind,
	remainingPlayers,
	stack,
	totalEntries,
}: UseStackQuickInputOptions) {
	const record = useRecordStack();
	const form = useForm({
		defaultValues: {
			left: countInput(remainingPlayers),
			stack: stack === null ? "" : formatNumber(stack),
			total: countInput(totalEntries),
		},
		onSubmit: async ({ value }) => {
			const left = parseWholeNumber(value.left);
			const total = parseWholeNumber(value.total);
			const counts =
				kind === "tournament"
					? {
							...(left === null ? {} : { remainingPlayers: left }),
							...(total === null ? {} : { totalEntries: total }),
						}
					: {};
			const saved = await record
				.mutateAsync({
					entryId,
					eventType: "update_stack",
					payload: {
						stackAmount: parseWholeNumber(value.stack) ?? 0,
						...counts,
					},
				})
				.catch(() => null);
			if (saved && document.activeElement instanceof HTMLElement) {
				document.activeElement.blur();
			}
		},
		validators: { onSubmit: schema },
	});

	return {
		form,
		isSaving: record.isPending,
		isTournament: kind === "tournament",
		onFormSubmit: (event: FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			event.stopPropagation();
			form.handleSubmit();
		},
		onTextChange:
			(handleChange: (value: string) => void) =>
			(event: ChangeEvent<HTMLInputElement>) => {
				handleChange(event.target.value);
			},
	};
}
