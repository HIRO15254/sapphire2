import { IconWifi, IconWifiOff } from "@tabler/icons-react";
import { type DisplayState, useOnlineStatusBar } from "./use-online-status-bar";

function getBarClassName(displayState: DisplayState): string {
	const base =
		"flex h-6 items-center justify-center gap-1.5 px-3 font-medium text-xs transition-colors duration-[var(--duration-slow)]";
	if (displayState === "offline") {
		return `${base} bg-warning-soft text-warning-text`;
	}
	return `${base} bg-success-soft text-success-text`;
}

export function OnlineStatusBar() {
	const { displayState } = useOnlineStatusBar();

	return (
		<div role="status">
			{displayState === "hidden" ? null : (
				<div className={getBarClassName(displayState)}>
					{displayState === "offline" ? (
						<>
							<IconWifiOff aria-hidden size={14} />
							<span>Offline — showing saved data</span>
						</>
					) : (
						<>
							<IconWifi aria-hidden size={14} />
							<span>Back online</span>
						</>
					)}
				</div>
			)}
		</div>
	);
}
