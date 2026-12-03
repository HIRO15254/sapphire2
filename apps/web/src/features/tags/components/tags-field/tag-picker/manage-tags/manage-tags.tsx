import {
	IconArrowsSort,
	IconDots,
	IconPencil,
	IconPlus,
	IconTrash,
} from "@tabler/icons-react";
import { TagFormSheet } from "@/features/tags/components/tag-form-sheet";
import { ActionSheet } from "@/shared/components/action-sheet";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { FormSheet } from "@/shared/components/form-sheet";
import { Button } from "@/shared/components/ui/button";
import { TagOrderList } from "./tag-order-list";
import { type UseManageTagsOptions, useManageTags } from "./use-manage-tags";

interface ManageTagsProps extends UseManageTagsOptions {
	open: boolean;
}

const ROW =
	"border-border hover:layer-accent active:layer-accent-pressed flex min-h-11 w-full cursor-pointer items-center gap-2.5 border-t text-left outline-none first:border-t-0 focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]";

export function ManageTags({ open, ...options }: ManageTagsProps) {
	const {
		canReorder,
		deleteDialog,
		form,
		isReordering,
		isSaving,
		menuTitle,
		onConfirm,
		onDeleteConfirm,
		onDeleteOpenChange,
		onMenuDelete,
		onMenuEdit,
		onMenuOpenChange,
		onMove,
		onNew,
		onReorder,
		onSheetOpenChange,
		orderRows,
		rows,
		title,
	} = useManageTags(options);

	return (
		<>
			<FormSheet
				confirmLabel="Done"
				isLoading={isSaving}
				onConfirm={onConfirm}
				onOpenChange={onSheetOpenChange}
				open={open}
				title={title}
			>
				<div className="flex flex-col gap-2.5 pt-1 pb-2">
					{isReordering ? (
						<TagOrderList onMove={onMove} rows={orderRows} />
					) : (
						<>
							<div className="bg-card border-border flex flex-col overflow-hidden rounded-lg border">
								<button
									className={`${ROW} text-primary-text px-3`}
									onClick={onNew}
									type="button"
								>
									<span className="flex w-5 flex-none justify-center">
										<IconPlus aria-hidden className="size-4" />
									</span>
									<span className="min-w-0 flex-1 truncate font-medium">
										New tag
									</span>
								</button>
								{rows.map((row) => (
									<button
										className={`${ROW} text-foreground pr-1 pl-3`}
										key={row.id}
										onClick={row.onOpen}
										type="button"
									>
										{row.color ? (
											<span
												aria-hidden
												className="size-2.5 flex-none rounded-full"
												style={{ background: row.color }}
											/>
										) : null}
										<span className="min-w-0 flex-1 truncate">{row.name}</span>
										<span className="text-muted-foreground flex-none text-[length:var(--m-text-footnote)]">
											{row.meta}
										</span>
										<span className="text-muted-foreground flex size-6 flex-none items-center justify-center">
											<IconDots aria-hidden className="size-4" />
										</span>
									</button>
								))}
							</div>
							{canReorder ? (
								<Button
									className="w-full"
									onClick={onReorder}
									size="xl"
									type="button"
									variant="ghost"
								>
									<IconArrowsSort aria-hidden />
									Reorder
								</Button>
							) : null}
						</>
					)}
				</div>
			</FormSheet>
			<ActionSheet
				groups={[
					{
						items: [
							{
								icon: <IconPencil aria-hidden />,
								label: "Edit",
								onSelect: onMenuEdit,
							},
						],
						label: "Actions",
					},
					{
						items: [
							{
								destructive: true,
								icon: <IconTrash aria-hidden />,
								label: "Delete",
								onSelect: onMenuDelete,
							},
						],
						label: "Danger",
					},
				]}
				onOpenChange={onMenuOpenChange}
				open={menuTitle !== null}
				title={menuTitle ?? ""}
			/>
			<ConfirmDialog
				description={deleteDialog?.description ?? ""}
				isPending={deleteDialog?.isPending ?? false}
				onConfirm={onDeleteConfirm}
				onOpenChange={onDeleteOpenChange}
				open={deleteDialog !== null}
				title={deleteDialog?.title ?? ""}
			/>
			<TagFormSheet {...form} />
		</>
	);
}
