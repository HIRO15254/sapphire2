import { closestCenter, DndContext } from "@dnd-kit/core";
import {
	SortableContext,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { IconGripVertical } from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { useTagOrderList } from "./use-tag-order-list";
import { useTagOrderRow } from "./use-tag-order-row";

interface TagOrderRowData {
	color: string | undefined;
	id: string;
	name: string;
}

interface TagOrderListProps {
	onMove: (activeId: string, overId: string) => void;
	rows: TagOrderRowData[];
}

export function TagOrderList({ onMove, rows }: TagOrderListProps) {
	const { onDragEnd, sensors } = useTagOrderList(onMove);
	return (
		<DndContext
			collisionDetection={closestCenter}
			onDragEnd={onDragEnd}
			sensors={sensors}
		>
			<SortableContext
				items={rows.map((row) => row.id)}
				strategy={verticalListSortingStrategy}
			>
				<ol
					aria-label="Tags in order"
					className="bg-card border-border m-0 flex list-none flex-col rounded-lg border p-0"
					data-vaul-no-drag
				>
					{rows.map((row) => (
						<TagOrderRow key={row.id} {...row} />
					))}
				</ol>
			</SortableContext>
		</DndContext>
	);
}

function TagOrderRow({ color, id, name }: TagOrderRowData) {
	const { handleProps, isDragging, setActivatorNodeRef, setNodeRef, style } =
		useTagOrderRow(id);
	return (
		<li
			className={cn(
				"border-border bg-card flex min-h-11 items-center gap-1.5 border-t pr-3 pl-1 first:rounded-t-lg first:border-t-0 last:rounded-b-lg",
				isDragging && "relative z-10 rounded-lg shadow-[var(--shadow-md)]"
			)}
			ref={setNodeRef}
			style={style}
		>
			<button
				{...handleProps}
				aria-label={`Reorder ${name}`}
				className="text-muted-foreground flex h-10 w-8 flex-none cursor-grab touch-none items-center justify-center rounded-md outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]"
				ref={setActivatorNodeRef}
				type="button"
			>
				<IconGripVertical aria-hidden className="size-4" />
			</button>
			{color ? (
				<span
					aria-hidden
					className="size-2.5 flex-none rounded-full"
					style={{ background: color }}
				/>
			) : null}
			<span className="min-w-0 flex-1 truncate">{name}</span>
		</li>
	);
}
