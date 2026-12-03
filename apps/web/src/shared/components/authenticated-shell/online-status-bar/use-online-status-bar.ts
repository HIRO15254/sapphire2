import { useEffect, useState } from "react";
import { useOnlineStatus } from "@/shared/hooks/use-online-status";

export type DisplayState = "hidden" | "offline" | "back-online";

const BACK_ONLINE_MS = 2000;

function displayStateOf(isOnline: boolean, phase: DisplayState): DisplayState {
	if (!isOnline) {
		return "offline";
	}
	return phase === "offline" ? "back-online" : phase;
}

export function useOnlineStatusBar(): { displayState: DisplayState } {
	const isOnline = useOnlineStatus();
	const [phase, setPhase] = useState<DisplayState>(
		isOnline ? "hidden" : "offline"
	);

	useEffect(() => {
		if (!isOnline) {
			setPhase("offline");
			return;
		}
		if (phase === "offline") {
			setPhase("back-online");
		}
	}, [isOnline, phase]);

	useEffect(() => {
		if (phase !== "back-online") {
			return;
		}
		const timer = setTimeout(() => setPhase("hidden"), BACK_ONLINE_MS);
		return () => clearTimeout(timer);
	}, [phase]);

	return { displayState: displayStateOf(isOnline, phase) };
}
