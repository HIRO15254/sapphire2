import {
	IconClockCheck,
	IconClockExclamation,
	IconClockPause,
	IconPencilCheck,
	IconStack2,
	IconUsers,
} from "@tabler/icons-react";
import type { StackFreshness } from "@/features/live/utils/live-clock";
import type { LiveKind } from "@/features/live/utils/live-entry";
import { cn } from "@/lib/utils";
import { Button } from "@/shared/components/ui/button";
import { FieldError } from "@/shared/components/ui/field";
import {
	type StackQuickInputValues,
	selectQuickError,
	useStackQuickInput,
} from "./use-stack-quick-input";

interface StackQuickInputProps extends StackQuickInputValues {
	entryId: string;
	kind: LiveKind;
	lastUpdate: { freshness: StackFreshness; text: string } | null;
}

const FRESHNESS = {
	critical: { className: "text-destructive-text", Icon: IconClockExclamation },
	fresh: { className: "text-muted-foreground", Icon: IconClockCheck },
	stale: { className: "text-warning-text", Icon: IconClockPause },
} as const;

const COUNT_INPUT =
	"w-9 bg-transparent font-mono text-[length:var(--m-text-body)] tabular-nums outline-none";

export function StackQuickInput({
	lastUpdate,
	...options
}: StackQuickInputProps) {
	const { form, isSaving, isTournament, onFormSubmit, onTextChange } =
		useStackQuickInput(options);
	const freshness = lastUpdate ? FRESHNESS[lastUpdate.freshness] : null;
	return (
		<form
			className="flex flex-col gap-1.5 px-3.5 pt-2 pb-2.5"
			noValidate
			onSubmit={onFormSubmit}
		>
			<div
				className={cn(
					"grid items-start gap-1.5",
					isTournament
						? "grid-cols-[minmax(0,1fr)_auto_auto]"
						: "grid-cols-[minmax(0,1fr)_auto]"
				)}
			>
				<form.Field name="stack">
					{(field) => (
						<div className="relative flex min-w-0 items-center">
							<IconStack2
								aria-hidden
								className="text-muted-foreground pointer-events-none absolute left-2.5 size-4"
							/>
							<input
								aria-invalid={field.state.meta.errors.length > 0 || undefined}
								aria-label="Current stack"
								className="border-input bg-card text-foreground focus:border-ring aria-invalid:border-destructive h-[var(--m-control)] w-full min-w-0 rounded-lg border pr-2.5 pl-[33px] font-mono text-[length:var(--m-text-body)] tabular-nums outline-none focus:shadow-[0_0_0_1px_var(--ring)]"
								inputMode="numeric"
								onBlur={field.handleBlur}
								onChange={onTextChange(field.handleChange)}
								type="text"
								value={field.state.value}
							/>
						</div>
					)}
				</form.Field>
				{isTournament ? (
					<div className="border-input bg-card focus-within:border-ring flex h-[var(--m-control)] items-center gap-0.5 rounded-lg border px-2">
						<IconUsers
							aria-hidden
							className="text-muted-foreground mr-1 size-4"
						/>
						<form.Field name="left">
							{(field) => (
								<input
									aria-invalid={field.state.meta.errors.length > 0 || undefined}
									aria-label="Players left"
									className={cn(COUNT_INPUT, "text-right")}
									inputMode="numeric"
									onBlur={field.handleBlur}
									onChange={onTextChange(field.handleChange)}
									type="text"
									value={field.state.value}
								/>
							)}
						</form.Field>
						<span aria-hidden className="text-muted-foreground font-mono">
							/
						</span>
						<form.Field name="total">
							{(field) => (
								<input
									aria-invalid={field.state.meta.errors.length > 0 || undefined}
									aria-label="Total entries"
									className={cn(COUNT_INPUT, "text-muted-foreground w-10")}
									inputMode="numeric"
									onBlur={field.handleBlur}
									onChange={onTextChange(field.handleChange)}
									type="text"
									value={field.state.value}
								/>
							)}
						</form.Field>
					</div>
				) : null}
				<Button
					aria-busy={isSaving}
					aria-label="Save stack"
					className="w-[var(--m-control)] px-0"
					disabled={isSaving}
					size="xl"
					title="Save stack"
					type="submit"
				>
					<IconPencilCheck aria-hidden className="size-[18px]" />
				</Button>
			</div>
			<form.Subscribe selector={selectQuickError}>
				{(error) => (error ? <FieldError>{error}</FieldError> : null)}
			</form.Subscribe>
			{lastUpdate && freshness ? (
				<p
					className={cn(
						"m-0 flex items-center gap-[5px] text-[length:var(--m-text-footnote)]",
						freshness.className
					)}
				>
					<freshness.Icon aria-hidden className="size-3" />
					{lastUpdate.text}
				</p>
			) : null}
		</form>
	);
}
