import { IconChevronDown } from "@tabler/icons-react";
import { Field } from "@/shared/components/ui/field";
import { Tag } from "@/shared/components/ui/tag";
import { TagPicker } from "./tag-picker";
import { type UseTagsFieldOptions, useTagsField } from "./use-tags-field";

interface TagsFieldProps extends Omit<UseTagsFieldOptions, "label"> {
	error?: string;
	label?: string;
}

export function TagsField({
	error,
	label = "Tags",
	...options
}: TagsFieldProps) {
	const { buttonLabel, chips, id, isPickerOpen, onOpenPicker, picker } =
		useTagsField({ ...options, label });

	return (
		<>
			<Field error={error} htmlFor={id} label={label}>
				<button
					aria-expanded={isPickerOpen}
					aria-haspopup="dialog"
					aria-label={buttonLabel}
					className="bg-card border-input text-foreground hover:layer-accent active:layer-accent-pressed aria-invalid:border-destructive flex min-h-[var(--m-control)] w-full cursor-pointer items-center gap-2 rounded-lg border py-[7px] pr-2.5 pl-3 text-left outline-none focus-visible:shadow-[0_0_0_2px_var(--background),0_0_0_4px_var(--ring)]"
					id={id}
					onClick={onOpenPicker}
					type="button"
				>
					<span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
						{chips.length > 0 ? (
							chips.map((chip) => (
								<Tag color={chip.color} key={chip.id}>
									{chip.name}
								</Tag>
							))
						) : (
							<span className="text-muted-foreground text-[length:var(--m-text-body)]">
								None
							</span>
						)}
					</span>
					<span className="text-muted-foreground flex flex-none">
						<IconChevronDown aria-hidden className="size-4" />
					</span>
				</button>
			</Field>
			<TagPicker open={isPickerOpen} {...picker} />
		</>
	);
}
