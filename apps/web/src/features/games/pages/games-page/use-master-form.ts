import { useState } from "react";
import type {
	GameGroup,
	GameVariant,
} from "@/features/games/hooks/use-game-masters";
import {
	useCreateGroup,
	useCreateVariant,
	useUpdateGroup,
	useUpdateVariant,
} from "@/features/games/hooks/use-game-mutations";
import { findMaster, type MasterData } from "@/features/games/utils/game-lists";
import type { GroupFormSubmit } from "./group-form";
import type { VariantFormSubmit } from "./variant-form";

export type FormKind = "group" | "variant";

interface FormRef {
	id: string | null;
	kind: FormKind;
}

const TITLES = {
	group: { create: "New structure", edit: "Edit structure" },
	variant: { create: "New game", edit: "Edit game" },
} as const satisfies Record<FormKind, { create: string; edit: string }>;

function groupSnapshot(group: GameGroup) {
	return {
		blind1Label: group.blind1Label,
		blind1Required: group.blind1Required,
		blind2Label: group.blind2Label,
		blind2Required: group.blind2Required,
		blind3Label: group.blind3Label,
		blind3Required: group.blind3Required,
		fixedAnteType: group.fixedAnteType,
		label: group.label,
	};
}

export function useMasterForm(data: MasterData) {
	const [target, setTarget] = useState<FormRef | null>(null);
	const createVariant = useCreateVariant();
	const updateVariant = useUpdateVariant();
	const createGroup = useCreateGroup();
	const updateGroup = useUpdateGroup();

	const editing = (kind: FormKind) =>
		target?.kind === kind && target.id
			? findMaster(data, { id: target.id, kind })
			: undefined;
	const variant = editing("variant") as GameVariant | undefined;
	const group = editing("group") as GameGroup | undefined;

	const pending = {
		group: createGroup.isPending || updateGroup.isPending,
		variant: createVariant.isPending || updateVariant.isPending,
	};

	return {
		form: target
			? {
					confirmLabel: target.id ? "Save" : "Create",
					group: group ?? null,
					isPending: pending[target.kind],
					key: target.id ?? "new",
					kind: target.kind,
					title: TITLES[target.kind][target.id ? "edit" : "create"],
					variant: variant ?? null,
				}
			: null,
		onEdit: (ref: { id: string; kind: FormKind }) => setTarget(ref),
		onFormOpenChange: (open: boolean) => {
			if (!open) {
				setTarget(null);
			}
		},
		onGroupSubmit: async (values: GroupFormSubmit) => {
			if (group) {
				await updateGroup.mutateAsync(
					{ id: group.id, ...values },
					groupSnapshot(group)
				);
			} else {
				await createGroup.mutateAsync(values);
			}
			setTarget(null);
		},
		onNew: (kind: FormKind) => setTarget({ id: null, kind }),
		onVariantSubmit: async (values: VariantFormSubmit) => {
			if (variant) {
				await updateVariant.mutateAsync(
					{ id: variant.id, ...values },
					{
						groupId: variant.groupId,
						label: variant.label,
						shortLabel: variant.shortLabel,
					}
				);
			} else {
				await createVariant.mutateAsync(values);
			}
			setTarget(null);
		},
	};
}
