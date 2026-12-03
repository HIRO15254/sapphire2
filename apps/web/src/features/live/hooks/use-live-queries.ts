import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import {
	findActiveLive,
	type LiveEntryDetail,
} from "@/features/live/utils/live-entry";
import { invalidateTargets } from "@/utils/optimistic-update";
import { trpc } from "@/utils/trpc";

const OPEN_LIVE_INPUT = { limit: 100, status: "open" } as const;

export function useActiveLive() {
	return useQuery({
		...trpc.live.list.queryOptions(OPEN_LIVE_INPUT),
		select: (page) => findActiveLive(page.items),
	});
}

export function useLiveDetail(id: string | null) {
	return useQuery({
		...trpc.live.getById.queryOptions({ id: id ?? "" }),
		enabled: id !== null,
	});
}

export function useTablePlayers(entryId: string) {
	return useQuery(
		trpc.tablePlayer.list.queryOptions({ activeOnly: true, entryId })
	);
}

export function useLiveMasterName(
	entry: LiveEntryDetail | undefined
): string | null {
	const roomId = entry?.roomId ?? "";
	const ringGameId = entry?.ringGameId ?? null;
	const tournamentId = entry?.tournamentId ?? null;
	const ringGames = useQuery({
		...trpc.ringGame.listByRoom.queryOptions({ includeArchived: true, roomId }),
		enabled: roomId !== "" && ringGameId !== null,
	});
	const tournaments = useQuery({
		...trpc.tournament.listByRoom.queryOptions({
			includeArchived: true,
			roomId,
		}),
		enabled: roomId !== "" && tournamentId !== null,
	});
	const masters = ringGameId === null ? tournaments.data : ringGames.data;
	const masterId = ringGameId ?? tournamentId;
	return masters?.find((master) => master.id === masterId)?.name ?? null;
}

export function useInvalidateLive() {
	const queryClient = useQueryClient();
	return useCallback(
		() =>
			invalidateTargets(queryClient, [
				{ filters: { queryKey: trpc.live.pathKey() } },
			]),
		[queryClient]
	);
}
