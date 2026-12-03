import type { TagValues } from "@/features/tags/hooks/use-tag-mutations";
import {
	TAG_COLORS,
	type TagKind,
	type TagRow,
} from "@/features/tags/utils/tags";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { firstError } from "@/shared/lib/form-errors";
import { useTagForm } from "./use-tag-form";

interface TagFormProps {
	formId: string;
	kind: TagKind;
	onSubmit: (values: TagValues) => Promise<void>;
	tag: TagRow | null;
	tags: readonly TagRow[];
}

export function TagForm({ formId, kind, onSubmit, tag, tags }: TagFormProps) {
	const {
		form,
		hasColor,
		nameError,
		onColorChange,
		onFormSubmit,
		onNameChange,
	} = useTagForm({ kind, onSubmit, tag, tags });

	return (
		<form
			className="flex flex-col gap-3.5 pt-1 pb-2"
			id={formId}
			noValidate
			onSubmit={onFormSubmit}
		>
			<form.Field name="name">
				{(field) => (
					<Field
						error={nameError ?? firstError(field.state.meta.errors)}
						htmlFor={`${formId}-name`}
						label="Name"
						required
					>
						<Input
							aria-required
							id={`${formId}-name`}
							onBlur={field.handleBlur}
							onChange={onNameChange(field.handleChange)}
							size="xl"
							type="text"
							value={field.state.value}
						/>
					</Field>
				)}
			</form.Field>
			{hasColor ? (
				<form.Field name="color">
					{(field) => (
						<Field label="Color">
							<div
								aria-label="Color"
								className="grid grid-cols-8 gap-1"
								role="radiogroup"
							>
								{TAG_COLORS.map((option) => (
									<label
										className="bg-card has-checked:bg-accent has-focus-visible:outline-ring flex h-10 cursor-pointer items-center justify-center rounded-md shadow-[inset_0_0_0_1px_var(--border)] outline-offset-2 has-checked:shadow-[inset_0_0_0_2px_var(--ring)] has-focus-visible:outline-2"
										key={option.color}
										title={option.label}
									>
										<input
											aria-label={option.label}
											checked={field.state.value === option.color}
											className="sr-only"
											name={`${formId}-color`}
											onChange={onColorChange(field.handleChange, option.color)}
											type="radio"
											value={option.color}
										/>
										<span
											aria-hidden
											className="size-[18px] rounded-full"
											style={{ background: option.value }}
										/>
									</label>
								))}
							</div>
						</Field>
					)}
				</form.Field>
			) : null}
		</form>
	);
}
