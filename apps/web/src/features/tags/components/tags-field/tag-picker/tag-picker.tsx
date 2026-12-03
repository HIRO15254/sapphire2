import {
	IconCheck,
	IconPlus,
	IconSearch,
	IconSettings,
} from "@tabler/icons-react";
import { TagFormSheet } from "@/features/tags/components/tag-form-sheet";
import { cn } from "@/lib/utils";
import { FormSheet } from "@/shared/components/form-sheet";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { ManageTags } from "./manage-tags";
import { type UseTagPickerOptions, useTagPicker } from "./use-tag-picker";

interface TagPickerProps extends UseTagPickerOptions {
	open: boolean;
}

const ROW =
	"border-border hover:layer-accent active:layer-accent-pressed flex min-h-11 w-full cursor-pointer items-center gap-2.5 border-t px-3 text-left outline-none first:border-t-0 focus-visible:shadow-[inset_0_0_0_2px_var(--ring)] disabled:cursor-default disabled:opacity-50";

export function TagPicker({ open, ...options }: TagPickerProps) {
	const {
		form,
		isCreating,
		manage,
		newLabel,
		noMatch,
		onDone,
		onNew,
		onOpenChange,
		onOpenManage,
		onQueryChange,
		query,
		rows,
		showManage,
		showNew,
	} = useTagPicker(options);

	return (
		<>
			<FormSheet
				confirmLabel="Done"
				isLoading={false}
				onConfirm={onDone}
				onOpenChange={onOpenChange}
				open={open}
				title="Tags"
			>
				<div className="flex flex-col gap-2.5 pt-1 pb-2">
					<div className="relative flex items-center">
						<IconSearch
							aria-hidden
							className="text-muted-foreground pointer-events-none absolute left-[11px] size-4"
						/>
						<Input
							aria-label="Search tags"
							className="pl-[34px] [&::-webkit-search-cancel-button]:appearance-none"
							onChange={onQueryChange}
							size="xl"
							type="search"
							value={query}
						/>
					</div>
					<div className="bg-card border-border flex flex-col overflow-hidden rounded-lg border">
						{showNew ? (
							<button
								className={cn(ROW, "text-primary-text")}
								disabled={isCreating}
								onClick={onNew}
								type="button"
							>
								<span className="flex w-5 flex-none justify-center">
									<IconPlus aria-hidden className="size-4" />
								</span>
								<span className="min-w-0 flex-1 truncate font-medium">
									{newLabel}
								</span>
							</button>
						) : null}
						{rows.map((row) => (
							<label
								className={cn(
									ROW,
									"text-foreground has-focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]"
								)}
								key={row.id}
							>
								<input
									checked={row.checked}
									className="sr-only"
									onChange={row.onToggle}
									type="checkbox"
								/>
								<span
									aria-hidden
									className={cn(
										"text-primary-foreground flex size-5 flex-none items-center justify-center rounded-md border",
										row.checked
											? "border-primary bg-primary"
											: "border-input bg-transparent"
									)}
								>
									{row.checked ? <IconCheck className="size-3.5" /> : null}
								</span>
								{row.color ? (
									<span
										aria-hidden
										className="size-2.5 flex-none rounded-full"
										style={{ background: row.color }}
									/>
								) : null}
								<span className="min-w-0 flex-1 truncate">{row.name}</span>
							</label>
						))}
					</div>
					{noMatch ? (
						<span className="text-muted-foreground px-1 text-[length:var(--m-text-footnote)]">
							No matching tags
						</span>
					) : null}
					{showManage ? (
						<Button
							className="w-full"
							onClick={onOpenManage}
							size="xl"
							type="button"
							variant="ghost"
						>
							<IconSettings aria-hidden />
							Manage tags
						</Button>
					) : null}
				</div>
			</FormSheet>
			<ManageTags {...manage} />
			<TagFormSheet {...form} />
		</>
	);
}
