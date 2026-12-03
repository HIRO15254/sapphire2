import { useId } from "react";
import {
	type TagValues,
	useCreateTag,
	useUpdateTag,
} from "@/features/tags/hooks/use-tag-mutations";
import type { TagKind, TagRow } from "@/features/tags/utils/tags";

interface UseTagFormSheetOptions {
	kind: TagKind;
	onCreated?: (id: string) => void;
	onOpenChange: (open: boolean) => void;
	onRemoved: (id: string) => void;
	tag: TagRow | null;
}

export function useTagFormSheet({
	kind,
	onCreated,
	onOpenChange,
	onRemoved,
	tag,
}: UseTagFormSheetOptions) {
	const createTag = useCreateTag(kind, onRemoved);
	const updateTag = useUpdateTag(kind);
	const formId = useId();

	return {
		confirmLabel: tag ? "Save" : "Create",
		formId,
		isPending: createTag.isPending || updateTag.isPending,
		onSubmit: async (values: TagValues) => {
			if (tag) {
				await updateTag.mutateAsync({
					id: tag.id,
					next: values,
					previous: {
						name: tag.name,
						...(tag.color ? { color: tag.color } : {}),
					},
				});
			} else {
				const created = await createTag.mutateAsync(values);
				onCreated?.(created.id);
			}
			onOpenChange(false);
		},
		title: tag ? "Edit tag" : "New tag",
	};
}
