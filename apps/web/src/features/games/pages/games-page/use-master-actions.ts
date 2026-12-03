import { useState } from "react";
import {
	type MasterTarget,
	useArchiveGroup,
	useArchiveMix,
	useArchiveVariant,
	useDeleteGroup,
	useDeleteMix,
	useDeleteVariant,
	useRestoreGroup,
	useRestoreMix,
	useRestoreVariant,
} from "@/features/games/hooks/use-game-mutations";
import {
	blockedReason,
	findMaster,
	type MasterData,
	type MasterRef,
} from "@/features/games/utils/game-lists";
import { isActive, type MasterKind } from "@/features/games/utils/game-masters";

function quietly(run: () => Promise<unknown>) {
	run().catch(() => undefined);
}

export function useMasterActions(
	data: MasterData,
	onEdit: (ref: MasterRef) => void
) {
	const [menu, setMenu] = useState<MasterRef | null>(null);
	const [deleting, setDeleting] = useState<MasterRef | null>(null);
	const reasonFor = (kind: MasterKind) => (id: string) =>
		blockedReason(data, { id, kind });

	const archivers = {
		group: useArchiveGroup(reasonFor("group")),
		mix: useArchiveMix(),
		variant: useArchiveVariant(reasonFor("variant")),
	};
	const restorers = {
		group: useRestoreGroup(),
		mix: useRestoreMix(reasonFor("mix")),
		variant: useRestoreVariant(reasonFor("variant")),
	};
	const deleters = {
		group: useDeleteGroup(),
		mix: useDeleteMix(),
		variant: useDeleteVariant(),
	};

	const menuItem = findMaster(data, menu);
	const deleteItem = findMaster(data, deleting);
	const takeMenu = (): (MasterRef & MasterTarget) | null => {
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
		onOpen: (kind: MasterKind, id: string) => () => setMenu({ id, kind }),
	};
}
