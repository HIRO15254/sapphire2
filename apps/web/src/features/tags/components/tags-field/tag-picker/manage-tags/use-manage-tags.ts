import { arrayMove } from "@dnd-kit/sortable";
import { useState } from "react";
import {
	useDeleteTag,
	useReorderTags,
} from "@/features/tags/hooks/use-tag-mutations";
import {
	deleteDescription,
	type TagKind,
	type TagRow,
	tagColorValue,
	usageMeta,
} from "@/features/tags/utils/tags";

export interface UseManageTagsOptions {
	kind: TagKind;
	onOpenChange: (open: boolean) => void;
	onRemoved: (id: string) => void;
	tags: TagRow[];
}

export function useManageTags({
	kind,
	onOpenChange,
	onRemoved,
	tags,
}: UseManageTagsOptions) {
	const [menuId, setMenuId] = useState<string | null>(null);
	const [deletingId, setDeletingId] = useState<string | null>(null);
	const [editing, setEditing] = useState<{ tag: TagRow | null } | null>(null);
	const [order, setOrder] = useState<string[] | null>(null);
	const deleteTag = useDeleteTag(kind, onRemoved);
	const reorderTags = useReorderTags(kind);

	const menuTag = tags.find((tag) => tag.id === menuId);
	const deletingTag = tags.find((tag) => tag.id === deletingId);
	const orderedTags = (order ?? []).flatMap((id) => {
		const tag = tags.find((other) => other.id === id);
		return tag ? [tag] : [];
	});

	const onReorderDone = async () => {
		const previous = tags.map((tag) => tag.id);
		const ids = [
			...orderedTags.map((tag) => tag.id),
			...previous.filter((id) => !order?.includes(id)),
		];
		if (ids.join() === previous.join()) {
			setOrder(null);
			return;
		}
		try {
			await reorderTags.mutateAsync({ ids, previous });
			setOrder(null);
			// biome-ignore lint/suspicious/noEmptyBlockStatements: The mutation shows its own failure feedback.
		} catch {}
	};

	return {
		canReorder: tags.length > 1,
		deleteDialog: deletingTag
			? {
					description: deleteDescription(kind, deletingTag.usageCount),
					isPending: deleteTag.isPending,
					title: `Delete ${deletingTag.name}?`,
				}
			: null,
		form: {
			kind,
			onOpenChange: (open: boolean) => {
				if (!open) {
					setEditing(null);
				}
			},
			onRemoved,
			open: editing !== null,
			tag: editing?.tag ?? null,
			tags,
		},
		isReordering: order !== null,
		isSaving: reorderTags.isPending,
		menuTitle: menuTag?.name ?? null,
		onConfirm: order ? onReorderDone : () => onOpenChange(false),
		onDeleteConfirm: async () => {
			if (!deletingTag || deleteTag.isPending) {
				return;
			}
			try {
				await deleteTag.mutateAsync(deletingTag.id);
				setDeletingId(null);
				// biome-ignore lint/suspicious/noEmptyBlockStatements: The mutation shows its own failure feedback.
			} catch {}
		},
		onDeleteOpenChange: (open: boolean) => {
			if (!open) {
				setDeletingId(null);
			}
		},
		onMenuDelete: () => {
			setDeletingId(menuId);
			setMenuId(null);
		},
		onMenuEdit: () => {
			setEditing(menuTag ? { tag: menuTag } : null);
			setMenuId(null);
		},
		onMenuOpenChange: (open: boolean) => {
			if (!open) {
				setMenuId(null);
			}
		},
		onMove: (activeId: string, overId: string) =>
			setOrder((current) =>
				current
					? arrayMove(
							current,
							current.indexOf(activeId),
							current.indexOf(overId)
						)
					: current
			),
		onNew: () => setEditing({ tag: null }),
		onReorder: () => setOrder(tags.map((tag) => tag.id)),
		onSheetOpenChange: (open: boolean) => {
			if (open) {
				return;
			}
			if (order) {
				setOrder(null);
				return;
			}
			onOpenChange(false);
		},
		orderRows: orderedTags.map((tag) => ({
			color: tagColorValue(tag.color),
			id: tag.id,
			name: tag.name,
		})),
		rows: tags.map((tag) => ({
			color: tagColorValue(tag.color),
			id: tag.id,
			meta: usageMeta(kind, tag.usageCount),
			name: tag.name,
			onOpen: () => setMenuId(tag.id),
		})),
		title: order ? "Reorder tags" : "Manage tags",
	};
}
