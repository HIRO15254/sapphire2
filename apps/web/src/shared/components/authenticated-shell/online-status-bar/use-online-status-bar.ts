import { useIsMutating } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useOnlineStatus } from "@/shared/hooks/use-online-status";

export type DisplayState = "hidden" | "offline" | "syncing" | "back-online";

type Phase = "online" | "offline" | "syncing" | "back-online";

const BACK_ONLINE_MS = 2000;

function displayStateOf(
	isOnline: boolean,
	phase: Phase,
	isMutating: number
): DisplayState {
	if (!isOnline) {
		return "offline";
	}
	if (phase === "online") {
		return "hidden";
	}
	if (phase === "back-online") {
		return "back-online";
	}
	return isMutating > 0 ? "syncing" : "back-online";
}

export function useOnlineStatusBar(): { displayState: DisplayState } {
	const isOnline = useOnlineStatus();
	const isMutating = useIsMutating();
	const [phase, setPhase] = useState<Phase>(isOnline ? "online" : "offline");

	useEffect(() => {
		if (!isOnline) {
			setPhase("offline");
			return;
		}
		if (phase === "offline" || phase === "syncing") {
			setPhase(isMutating > 0 ? "syncing" : "back-online");
		}
	}, [isOnline, isMutating, phase]);

	useEffect(() => {
		if (phase !== "back-online") {
			return;
		}
		const timer = setTimeout(() => setPhase("online"), BACK_ONLINE_MS);
		return () => clearTimeout(timer);
	}, [phase]);

	return { displayState: displayStateOf(isOnline, phase, isMutating) };
}
