import { IconRefresh, IconWifi, IconWifiOff } from "@tabler/icons-react";
import { type DisplayState, useOnlineStatusBar } from "./use-online-status-bar";

function getBarClassName(displayState: DisplayState): string {
	const base =
		"flex h-6 items-center justify-center gap-1.5 px-3 font-medium text-xs transition-colors duration-[var(--duration-slow)]";
	if (displayState === "offline") {
		return `${base} bg-warning-soft text-warning-text`;
	}
	if (displayState === "syncing") {
		return `${base} bg-primary-soft text-primary-text`;
	}
	return `${base} bg-success-soft text-success-text`;
}

export function OnlineStatusBar() {
	const { displayState } = useOnlineStatusBar();

	return (
		<div role="status">
			{displayState === "hidden" ? null : (
				<div className={getBarClassName(displayState)}>
					{displayState === "offline" && (
						<>
							<IconWifiOff aria-hidden size={14} />
							<span>Offline — changes will sync when back online</span>
						</>
					)}
					{displayState === "syncing" && (
						<>
							<IconRefresh aria-hidden className="animate-spin" size={14} />
							<span>Syncing...</span>
						</>
					)}
					{displayState === "back-online" && (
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
