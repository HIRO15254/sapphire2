import { type ChangeEvent, useState } from "react";
import { useCreateTag } from "@/features/tags/hooks/use-tag-mutations";
import {
	hasTagNamed,
	MAX_TAG_NAME_LENGTH,
	matchTags,
	type TagKind,
	type TagRow,
	tagColorValue,
} from "@/features/tags/utils/tags";

export interface UseTagPickerOptions {
	kind: TagKind;
	onDone: () => void;
	onOpenChange: (open: boolean) => void;
	onRemoved: (id: string) => void;
	onSelect: (id: string) => void;
	onToggle: (id: string) => void;
	selected: string[];
	tags: TagRow[];
}

export function useTagPicker({
	kind,
	onDone,
	onOpenChange,
	onRemoved,
	onSelect,
	onToggle,
	selected,
	tags,
}: UseTagPickerOptions) {
	const [query, setQuery] = useState("");
	const [isFormOpen, setFormOpen] = useState(false);
	const [isManageOpen, setManageOpen] = useState(false);
	const createTag = useCreateTag(kind, onRemoved);
	const needle = query.trim();

	const rows = matchTags(tags, needle).map((tag) => ({
		checked: selected.includes(tag.id),
		color: tagColorValue(tag.color),
		id: tag.id,
		name: tag.name,
		onToggle: () => onToggle(tag.id),
	}));

	return {
		form: {
			kind,
			onCreated: onSelect,
			onOpenChange: setFormOpen,
			onRemoved,
			open: isFormOpen,
			tag: null,
			tags,
		},
		isCreating: createTag.isPending,
		manage: {
			kind,
			onOpenChange: setManageOpen,
			onRemoved,
			open: isManageOpen,
			tags,
		},
		newLabel: needle ? `Create “${needle}”` : "New tag",
		noMatch: needle !== "" && rows.length === 0,
		onDone: () => {
			setQuery("");
			onDone();
		},
		onNew: async () => {
			if (!needle) {
				setFormOpen(true);
				return;
			}
			try {
				const created = await createTag.mutateAsync({
					name: needle.slice(0, MAX_TAG_NAME_LENGTH),
				});
				onSelect(created.id);
				setQuery("");
				// biome-ignore lint/suspicious/noEmptyBlockStatements: The mutation shows its own failure feedback.
			} catch {}
		},
		onOpenChange: (open: boolean) => {
			if (!open) {
				setQuery("");
			}
			onOpenChange(open);
		},
		onOpenManage: () => setManageOpen(true),
		onQueryChange: (event: ChangeEvent<HTMLInputElement>) =>
			setQuery(event.target.value),
		query,
		rows,
		showManage: tags.length > 0,
		showNew: needle === "" || !hasTagNamed(tags, needle),
	};
}
