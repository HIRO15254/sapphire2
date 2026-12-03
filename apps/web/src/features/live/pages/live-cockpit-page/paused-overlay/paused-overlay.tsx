import { IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";
import { Button } from "@/shared/components/ui/button";
import { usePausedOverlay } from "./use-paused-overlay";

interface PausedOverlayProps {
	isResuming: boolean;
	onResume: () => void;
	pausedAt: string | null;
}

export function PausedOverlay({
	isResuming,
	onResume,
	pausedAt,
}: PausedOverlayProps) {
	const { pausedFor } = usePausedOverlay(pausedAt);
	return (
		<div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[color-mix(in_oklab,var(--background)_72%,transparent)] backdrop-blur-[2px]">
			<IconPlayerPause aria-hidden className="text-warning-text size-6" />
			<span className="font-semibold">Paused</span>
			<span className="font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums">
				{pausedFor}
			</span>
			<Button
				aria-busy={isResuming}
				className="mt-1"
				disabled={isResuming}
				onClick={onResume}
				type="button"
			>
				<IconPlayerPlay aria-hidden />
				Resume
			</Button>
		</div>
	);
}
