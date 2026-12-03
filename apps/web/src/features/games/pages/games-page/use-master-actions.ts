import { useState } from "react";
import {
	type MasterTarget,
	useArchiveGroup,
	useArchiveVariant,
	useDeleteGroup,
	useDeleteVariant,
	useRestoreGroup,
	useRestoreVariant,
} from "@/features/games/hooks/use-game-mutations";
import {
	blockedReason,
	findMaster,
	type MasterData,
} from "@/features/games/utils/game-lists";
import { isActive } from "@/features/games/utils/game-masters";
import type { FormKind } from "./use-master-form";

interface ActionRef {
	id: string;
	kind: FormKind;
}

function quietly(run: () => Promise<unknown>) {
	run().catch(() => undefined);
}

export function useMasterActions(
	data: MasterData,
	onEdit: (ref: ActionRef) => void
) {
	const [menu, setMenu] = useState<ActionRef | null>(null);
	const [deleting, setDeleting] = useState<ActionRef | null>(null);
	const reasonFor = (kind: FormKind) => (id: string) =>
		blockedReason(data, { id, kind });

	const archivers = {
		group: useArchiveGroup(reasonFor("group")),
		variant: useArchiveVariant(reasonFor("variant")),
	};
	const restorers = {
		group: useRestoreGroup(),
		variant: useRestoreVariant(reasonFor("variant")),
	};
	const deleters = {
		group: useDeleteGroup(),
		variant: useDeleteVariant(),
	};

	const menuItem = findMaster(data, menu);
	const deleteItem = findMaster(data, deleting);
	const takeMenu = (): (ActionRef & MasterTarget) | null => {
		setMenu(null);
		return menu && menuItem ? { ...menu, label: menuItem.label } : null;
	};

	return {
		deleteDialog:
			deleting && deleteItem
				? {
						isPending: deleters[deleting.kind].isPending,
						title: `Delete ${deleteItem.label}?`,
					}
				: null,
		menu:
			menu && menuItem
				? {
						archived: !isActive(menuItem),
						inUse: menuItem.isReferenced,
						note: blockedReason(data, menu),
						title: menuItem.label,
					}
				: null,
		onDeleteConfirm: async () => {
			if (!(deleting && deleteItem) || deleters[deleting.kind].isPending) {
				return;
			}
			try {
				await deleters[deleting.kind].mutateAsync({
					id: deleting.id,
					label: deleteItem.label,
				});
				setDeleting(null);
				// biome-ignore lint/suspicious/noEmptyBlockStatements: The mutation shows its own failure feedback.
			} catch {}
		},
		onDeleteOpenChange: (open: boolean) => {
			if (!open) {
				setDeleting(null);
			}
		},
		onMenuArchive: () => {
			const target = takeMenu();
			if (target) {
				quietly(() => archivers[target.kind].mutateAsync(target));
			}
		},
		onMenuDelete: () => {
			const target = takeMenu();
			if (target) {
				setDeleting({ id: target.id, kind: target.kind });
			}
		},
		onMenuEdit: () => {
			const target = takeMenu();
			if (target) {
				onEdit(target);
			}
		},
		onMenuOpenChange: (open: boolean) => {
			if (!open) {
				setMenu(null);
			}
		},
		onMenuRestore: () => {
			const target = takeMenu();
			if (target) {
				quietly(() => restorers[target.kind].mutateAsync(target));
			}
		},
		onOpen: (kind: FormKind, id: string) => () => setMenu({ id, kind }),
	};
}
