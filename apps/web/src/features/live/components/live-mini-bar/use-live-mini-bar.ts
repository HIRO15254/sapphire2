import { useLocation } from "@tanstack/react-router";
import {
	useActiveLive,
	useLiveDetail,
	useLiveMasterName,
} from "@/features/live/hooks/use-live-queries";
import {
	currentPlay,
	currentStack,
	isCockpitPath,
	liveTitle,
} from "@/features/live/utils/live-entry";
import { useElapsedTime } from "@/shared/hooks/use-elapsed-time";
import { formatNumber } from "@/utils/format-number";

export function useLiveMiniBar() {
	const { pathname } = useLocation();
	const { data: active } = useActiveLive();
	const { data: detail } = useLiveDetail(active?.id ?? null);
	const masterName = useLiveMasterName(detail);
	const play = active ? currentPlay(active) : null;
	const elapsed = useElapsedTime(play?.startedAt);

	if (!(active && play) || isCockpitPath(pathname)) {
		return { bar: null };
	}
	const stack = detail ? currentStack(detail) : null;
	const title = liveTitle(active, masterName);
	return {
		bar: {
			entryId: active.id,
			isPaused: play.status === "paused",
			summary: stack === null ? elapsed : `${elapsed} · ${formatNumber(stack)}`,
			title: active.roomName ? `${active.roomName} · ${title}` : title,
		},
	};
}
