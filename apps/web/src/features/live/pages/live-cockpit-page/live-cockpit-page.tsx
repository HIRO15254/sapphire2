import {
	IconHome,
	IconLink,
	IconPlayerPause,
	IconPlayerPlay,
	IconUserSearch,
} from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/shared/components/page-header";
import { LoadErrorState, NotFoundState } from "@/shared/components/query-state";
import {
	Empty,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/shared/components/ui/empty";
import { IconButton } from "@/shared/components/ui/icon-button";
import { Spinner } from "@/shared/components/ui/spinner";
import { LiveTable } from "./live-table/live-table";
import { PausedOverlay } from "./paused-overlay/paused-overlay";
import { StackQuickInput } from "./stack-quick-input/stack-quick-input";
import { useLiveCockpitPage } from "./use-live-cockpit-page";

export function LiveCockpitPage({ entryId }: { entryId: string }) {
	const { cockpit, failure, isRetrying, onRetry } = useLiveCockpitPage(entryId);

	if (!cockpit) {
		let body = (
			<div className="text-muted-foreground flex justify-center py-6">
				<Spinner />
			</div>
		);
		if (failure === "not-found") {
			body = (
				<NotFoundState
					entity="Live session"
					listHref="/"
					listIcon={IconHome}
					listLabel="Home"
				/>
			);
		} else if (failure === "retryable") {
			body = (
				<LoadErrorState
					entity="live session"
					isRetrying={isRetrying}
					onRetry={onRetry}
				/>
			);
		}
		return (
			<div className="flex h-full flex-col">
				<PageHeader back={{ fallbackTo: "/" }} heading="" />
				{body}
			</div>
		);
	}

	return (
		<div className="flex h-full flex-col">
			<PageHeader
				actions={
					<IconButton
						aria-busy={cockpit.isPausePending}
						disabled={cockpit.isPausePending}
						label={cockpit.isPaused ? "Resume" : "Pause"}
						onClick={cockpit.onTogglePause}
						size="xl"
						type="button"
					>
						{cockpit.isPaused ? (
							<IconPlayerPlay aria-hidden />
						) : (
							<IconPlayerPause aria-hidden />
						)}
					</IconButton>
				}
				back={{ fallbackTo: "/" }}
				className="h-[52px] border-b-0 pr-1"
				heading={
					<span className="flex min-w-0 flex-col">
						<span className="flex min-w-0 items-center gap-1.5">
							<span className="truncate text-[length:var(--m-text-secondary)]">
								{cockpit.title}
							</span>
							{cockpit.linkLabel ? (
								<span
									aria-label={cockpit.linkLabel}
									className="border-border text-muted-foreground inline-flex h-5 flex-none items-center rounded-full border px-[7px]"
									role="img"
									title={cockpit.linkLabel}
								>
									<IconLink aria-hidden className="size-3" />
								</span>
							) : null}
						</span>
						<span className="text-muted-foreground truncate font-normal tracking-normal text-[length:var(--m-text-footnote)]">
							{cockpit.room} ·{" "}
							<span className="font-mono tabular-nums">{cockpit.elapsed}</span>
						</span>
					</span>
				}
			/>
			<div className="relative flex min-h-0 flex-1 flex-col">
				{cockpit.isKeyboardOpen ? null : (
					<LiveTable
						dealer={cockpit.dealer}
						detail={cockpit.detail}
						seats={cockpit.seats}
						stack={cockpit.stack}
						standing={cockpit.standing}
					/>
				)}
				<div
					className={cn(
						"flex min-h-0 flex-1 flex-col items-center justify-center",
						!cockpit.isKeyboardOpen && "border-border mt-1.5 border-t"
					)}
				>
					<Empty className="py-4">
						<EmptyHeader>
							<EmptyMedia>
								<IconUserSearch aria-hidden />
							</EmptyMedia>
							<EmptyTitle>No player selected</EmptyTitle>
						</EmptyHeader>
					</Empty>
				</div>
				<div className="border-border bg-card flex-none border-t">
					<StackQuickInput
						entryId={entryId}
						key={cockpit.quickInput.key}
						kind={cockpit.kind}
						lastUpdate={cockpit.lastUpdate}
						remainingPlayers={cockpit.quickInput.remainingPlayers}
						stack={cockpit.quickInput.stack}
						totalEntries={cockpit.quickInput.totalEntries}
					/>
				</div>
				{cockpit.isPaused ? (
					<PausedOverlay
						isResuming={cockpit.isPausePending}
						onResume={cockpit.onTogglePause}
						pausedAt={cockpit.pausedAt}
					/>
				) : null}
			</div>
		</div>
	);
}
