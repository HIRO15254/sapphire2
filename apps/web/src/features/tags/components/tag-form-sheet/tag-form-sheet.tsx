import type { TagKind, TagRow } from "@/features/tags/utils/tags";
import { FormSheet } from "@/shared/components/form-sheet";
import { TagForm } from "./tag-form";
import { useTagFormSheet } from "./use-tag-form-sheet";

interface TagFormSheetProps {
	kind: TagKind;
	onCreated?: (id: string) => void;
	onOpenChange: (open: boolean) => void;
	onRemoved: (id: string) => void;
	open: boolean;
	tag: TagRow | null;
	tags: readonly TagRow[];
}

export function TagFormSheet({
	kind,
	onCreated,
	onOpenChange,
	onRemoved,
	open,
	tag,
	tags,
}: TagFormSheetProps) {
	const { confirmLabel, formId, isPending, onSubmit, title } = useTagFormSheet({
		kind,
		onCreated,
		onOpenChange,
		onRemoved,
		tag,
	});
	return (
		<FormSheet
			confirmLabel={confirmLabel}
			formId={formId}
			isLoading={isPending}
			onOpenChange={onOpenChange}
			open={open}
			title={title}
		>
			<TagForm
				formId={formId}
				kind={kind}
				onSubmit={onSubmit}
				tag={tag}
				tags={tags}
			/>
		</FormSheet>
	);
}
