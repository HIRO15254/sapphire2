import {
	TAG_COLOR_NAMES,
	type TagColor,
} from "@sapphire2/db/constants/player-tag-colors";
import { useForm } from "@tanstack/react-form";
import { type ChangeEvent, type FormEvent, useState } from "react";
import z from "zod";
import type { TagValues } from "@/features/tags/hooks/use-tag-mutations";
import {
	DUPLICATE_TAG_NAME,
	hasTagNamed,
	MAX_TAG_NAME_LENGTH,
	type TagKind,
	type TagRow,
} from "@/features/tags/utils/tags";
import { trpcErrorCode } from "@/shared/lib/query-failure";

const tagFormSchema = z.object({
	color: z.enum(TAG_COLOR_NAMES),
	name: z
		.string()
		.trim()
		.min(1, "Enter a name")
		.max(MAX_TAG_NAME_LENGTH, `Use ${MAX_TAG_NAME_LENGTH} characters or fewer`),
});

interface UseTagFormOptions {
	kind: TagKind;
	onSubmit: (values: TagValues) => Promise<void>;
	tag: TagRow | null;
	tags: readonly TagRow[];
}

export function useTagForm({ kind, onSubmit, tag, tags }: UseTagFormOptions) {
	const [nameError, setNameError] = useState<string | null>(null);
	const color: TagColor = tag?.color ?? "gray";
	const form = useForm({
		defaultValues: { color, name: tag?.name ?? "" },
		onSubmit: async ({ value }) => {
			const name = value.name.trim();
			if (hasTagNamed(tags, name, tag?.id ?? null)) {
				setNameError(DUPLICATE_TAG_NAME);
				return;
			}
			try {
				await onSubmit(
					kind === "player" ? { color: value.color, name } : { name }
				);
			} catch (error) {
				if (trpcErrorCode(error) === "CONFLICT") {
					setNameError(DUPLICATE_TAG_NAME);
				}
			}
		},
		validators: { onSubmit: tagFormSchema },
	});

	return {
		form,
		hasColor: kind === "player",
		nameError,
		onColorChange:
			(handleChange: (value: TagColor) => void, next: TagColor) => () =>
				handleChange(next),
		onFormSubmit: (event: FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			event.stopPropagation();
			form.handleSubmit();
		},
		onNameChange:
			(handleChange: (value: string) => void) =>
			(event: ChangeEvent<HTMLInputElement>) => {
				setNameError(null);
				handleChange(event.target.value);
			},
	};
}
