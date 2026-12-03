import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import {
	usePauseLive,
	useResumeLive,
} from "@/features/live/hooks/use-live-mutations";
import {
	useLiveDetail,
	useLiveMasterName,
	useTablePlayers,
} from "@/features/live/hooks/use-live-queries";
import {
	clockTime,
	formatAgo,
	minutesSince,
	stackFreshness,
} from "@/features/live/utils/live-clock";
import {
	currentPlay,
	currentStack,
	type LiveEntryDetail,
	latestEvent,
	liveTitle,
} from "@/features/live/utils/live-entry";
import {
	buildSeats,
	dealerPoint,
	seatCount,
} from "@/features/live/utils/table-seats";
import { useElapsedTime } from "@/shared/hooks/use-elapsed-time";
import { useKeyboardOpen } from "@/shared/hooks/use-keyboard-open";
import { useNowTick } from "@/shared/hooks/use-now-tick";
import { classifyQueryFailure } from "@/shared/lib/query-failure";
import { formatNumber } from "@/utils/format-number";

function lastStackUpdate(
	detail: LiveEntryDetail,
	startedAt: string | null,
	now: number
) {
	const update = latestEvent(detail.events, "update_stack");
	const reference = update
		? { at: update.occurredAt, label: "Last update" }
		: startedAt && { at: startedAt, label: "Started" };
	if (!reference) {
		return null;
	}
	const minutesAgo = minutesSince(reference.at, now);
	return {
		freshness: stackFreshness(minutesAgo),
		text: `${reference.label} ${clockTime(new Date(reference.at))} · ${formatAgo(minutesAgo)}`,
	};
}

function quickInputValues(detail: LiveEntryDetail, stack: number | null) {
	const remainingPlayers = detail.progress?.remainingPlayers ?? null;
	const totalEntries = detail.progress?.totalEntries ?? null;
	return {
		key: `${stack}-${remainingPlayers}-${totalEntries}`,
		remainingPlayers,
		stack,
		totalEntries,
	};
}

function tableCenter(detail: LiveEntryDetail, stack: number | null) {
	if (detail.kind === "cash") {
		const { bigBlind } = detail.cash;
		return {
			detail:
				stack !== null && bigBlind
					? `${formatNumber(Math.round(stack / bigBlind))} BB`
					: null,
			standing: null,
		};
	}
	const { progress } = detail;
	if (!progress || progress.remainingPlayers === null) {
		return { detail: null, standing: null };
	}
	const total =
		progress.totalEntries === null
			? ""
			: ` / ${formatNumber(progress.totalEntries)}`;
	const average =
		progress.averageStack === null
			? ""
			: ` · Avg ${formatNumber(progress.averageStack)}`;
	return {
		detail: null,
		standing: {
			label: "Left",
			value: `${formatNumber(progress.remainingPlayers)}${total}${average}`,
		},
	};
}

export function useLiveCockpitPage(entryId: string) {
	const navigate = useNavigate();
	const detailQuery = useLiveDetail(entryId);
	const playersQuery = useTablePlayers(entryId);
	const detail = detailQuery.data;
	const masterName = useLiveMasterName(detail);
	const isKeyboardOpen = useKeyboardOpen();
	const pause = usePauseLive();
	const resume = useResumeLive();
	const now = useNowTick(60_000);
	const play = detail ? currentPlay(detail) : null;
	const elapsed = useElapsedTime(play?.startedAt);

	useEffect(() => {
		if (detail && !play) {
			navigate({ replace: true, to: "/" });
		}
	}, [detail, navigate, play]);

	const failure = detailQuery.isError
		? classifyQueryFailure(detailQuery.error)
		: null;
	const isGone = failure === "not-found";

	if (!(detail && play) || isGone) {
		return {
			cockpit: null,
			failure: isGone || !detail ? failure : null,
			isRetrying: detailQuery.isFetching,
			onRetry: () => detailQuery.refetch(),
		};
	}

	const stack = currentStack(detail);
	const seats = buildSeats(
		playersQuery.data?.items ?? [],
		seatCount(detail.ruleVersion.tableSize)
	);
	const buttonSeat =
		detail.currentButtonSeat === null
			? null
			: seats.find((seat) => seat.position === detail.currentButtonSeat);
	const isPaused = play.status === "paused";
	const masterId = detail.ringGameId ?? detail.tournamentId;
	const linkTarget = [detail.roomName, masterName].filter(Boolean).join(" ");

	return {
		cockpit: {
			dealer: buttonSeat
				? {
						label: `Dealer button at seat ${buttonSeat.number}`,
						point: dealerPoint(buttonSeat.point),
					}
				: null,
			elapsed,
			isKeyboardOpen,
			isPaused,
			isPausePending: pause.isPending || resume.isPending,
			kind: detail.kind,
			lastUpdate: lastStackUpdate(detail, play.startedAt, now),
			linkLabel:
				masterId === null
					? null
					: `Linked to ${linkTarget || liveTitle(detail, masterName)}`,
			onTogglePause: () => {
				const request = isPaused
					? resume.mutateAsync({
							entryId,
							eventType: "session_resume",
							payload: {},
						})
					: pause.mutateAsync({
							entryId,
							eventType: "session_pause",
							payload: {},
						});
				request.catch(() => undefined);
			},
			pausedAt: isPaused
				? (latestEvent(detail.events, "session_pause")?.occurredAt ?? null)
				: null,
			quickInput: quickInputValues(detail, stack),
			room: detail.roomName ?? "No room",
			seats,
			stack: stack === null ? "—" : formatNumber(stack),
			title: liveTitle(detail, masterName),
			...tableCenter(detail, stack),
		},
		failure: null,
		isRetrying: false,
		onRetry: () => detailQuery.refetch(),
	};
}
