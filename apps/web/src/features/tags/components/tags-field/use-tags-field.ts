import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTagList } from "@/features/tags/hooks/use-tags";
import { type TagKind, tagColorValue } from "@/features/tags/utils/tags";

export interface UseTagsFieldOptions {
	kind: TagKind;
	label: string;
	onChange: (ids: string[]) => void;
	value: string[];
}

export function useTagsField({
	kind,
	label,
	onChange,
	value,
}: UseTagsFieldOptions) {
	const id = useId();
	const tags = useTagList(kind);
	const [isPickerOpen, setPickerOpen] = useState(false);
	const [draft, setDraft] = useState<string[]>([]);
	const latest = useRef({ onChange, value });
	useEffect(() => {
		latest.current = { onChange, value };
	});

	const onRemoved = useCallback((tagId: string) => {
		setDraft((picked) => picked.filter((other) => other !== tagId));
		const { onChange: change, value: current } = latest.current;
		if (current.includes(tagId)) {
			change(current.filter((other) => other !== tagId));
		}
	}, []);

	const chips = (tags ?? [])
		.filter((tag) => value.includes(tag.id))
		.map((tag) => ({
			color: tagColorValue(tag.color),
			id: tag.id,
			name: tag.name,
		}));

	return {
		buttonLabel: `${label}: ${chips.length > 0 ? chips.map((chip) => chip.name).join(", ") : "None"}`,
		chips,
		id,
		isPickerOpen,
		onOpenPicker: () => {
			setDraft(value);
			setPickerOpen(true);
		},
		picker: {
			kind,
			onDone: () => {
				const listed = (tags ?? [])
					.filter((tag) => draft.includes(tag.id))
					.map((tag) => tag.id);
				onChange([
					...listed,
					...draft.filter((tagId) => !listed.includes(tagId)),
				]);
				setPickerOpen(false);
			},
			onOpenChange: setPickerOpen,
			onRemoved,
			onSelect: (tagId: string) =>
				setDraft((current) =>
					current.includes(tagId) ? current : [...current, tagId]
				),
			onToggle: (tagId: string) =>
				setDraft((current) =>
					current.includes(tagId)
						? current.filter((other) => other !== tagId)
						: [...current, tagId]
				),
			selected: draft,
			tags: tags ?? [],
		},
	};
}
