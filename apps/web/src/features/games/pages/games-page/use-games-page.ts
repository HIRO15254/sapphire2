import { useState } from "react";
import { isActive, type MasterKind } from "@/features/games/utils/game-masters";
import { useGamesLists } from "./use-games-lists";
import { useMasterActions } from "./use-master-actions";
import { useMasterForm } from "./use-master-form";

export type GamesTab = "games" | "mixes" | "structures";

const NEW_MASTER = {
	games: { kind: "variant", label: "New game" },
	mixes: { kind: "mix", label: "New mix" },
	structures: { kind: "group", label: "New structure" },
} as const satisfies Record<GamesTab, { kind: MasterKind; label: string }>;

function isTab(value: string): value is GamesTab {
	return value in NEW_MASTER;
}

export function useGamesPage() {
	const [tab, setTab] = useState<GamesTab>("games");
	const lists = useGamesLists();
	const forms = useMasterForm(lists.data);
	const actions = useMasterActions(lists.data, forms.onEdit);
	const newMaster = NEW_MASTER[tab];

	return {
		...lists,
		...actions,
		...forms,
		activeGroups: lists.data.groups?.filter(isActive) ?? [],
		addLabel: newMaster.label,
		onAdd: () => forms.onNew(newMaster.kind),
		onTabChange: (value: string) => {
			if (isTab(value)) {
				setTab(value);
			}
		},
		tab,
	};
}
