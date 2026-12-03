import { type QueryKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { TagKind, TagRow } from "@/features/tags/utils/tags";
import { invalidateTargets } from "@/utils/optimistic-update";
import { trpc, trpcClient } from "@/utils/trpc";

interface TagListQuery {
	queryFn: () => Promise<TagRow[]>;
	queryKey: QueryKey;
}

function tagListQuery(kind: TagKind): TagListQuery {
	switch (kind) {
		case "entry":
			return {
				queryFn: () => trpcClient.entryTag.list.query(),
				queryKey: trpc.entryTag.list.queryKey(),
			};
		case "hand":
			return {
				queryFn: () => trpcClient.handTag.list.query(),
				queryKey: trpc.handTag.list.queryKey(),
			};
		case "tournament":
			return {
				queryFn: () => trpcClient.tournamentTag.list.query(),
				queryKey: trpc.tournamentTag.list.queryKey(),
			};
		default:
			return {
				queryFn: () => trpcClient.playerTag.list.query(),
				queryKey: trpc.playerTag.list.queryKey(),
			};
	}
}

const TAG_PATHS = {
	entry: () => trpc.entryTag.pathKey(),
	hand: () => trpc.handTag.pathKey(),
	player: () => trpc.playerTag.pathKey(),
	tournament: () => trpc.tournamentTag.pathKey(),
} satisfies Record<TagKind, () => unknown>;

const OWNER_PATHS = {
	entry: () => trpc.entry.pathKey(),
	hand: () => trpc.hand.pathKey(),
	player: () => trpc.player.pathKey(),
	tournament: () => trpc.tournament.pathKey(),
} satisfies Record<TagKind, () => unknown>;

export function useTagList(kind: TagKind) {
	return useQuery(tagListQuery(kind)).data;
}

export function useInvalidateTags(kind: TagKind) {
	const queryClient = useQueryClient();
	return useCallback(
		(withOwners: boolean) =>
			invalidateTargets(queryClient, [
				{ filters: { queryKey: TAG_PATHS[kind]() } },
				...(withOwners ? [{ filters: { queryKey: OWNER_PATHS[kind]() } }] : []),
			]),
		[kind, queryClient]
	);
}
