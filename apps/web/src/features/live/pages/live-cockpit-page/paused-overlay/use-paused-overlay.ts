import { formatStopwatch } from "@/features/live/utils/live-clock";
import { useNowTick } from "@/shared/hooks/use-now-tick";

export function usePausedOverlay(pausedAt: string | null) {
	const now = useNowTick(1000);
	return {
		pausedFor: pausedAt === null ? "—" : formatStopwatch(pausedAt, now),
	};
}
