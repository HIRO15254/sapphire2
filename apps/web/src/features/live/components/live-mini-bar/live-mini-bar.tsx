import { IconChevronUp, IconPlayerPause } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/shared/components/ui/badge";
import { useLiveMiniBar } from "./use-live-mini-bar";

export function LiveMiniBar() {
	const { bar } = useLiveMiniBar();
	if (!bar) {
		return null;
	}
	return (
		<Link
			aria-label={`Open live session: ${bar.title}`}
			className="bg-card border-border text-foreground flex h-11 shrink-0 items-center gap-2 border-y pr-1 pl-3.5"
			params={{ entryId: bar.entryId }}
			to="/live/$entryId"
		>
			{bar.isPaused ? (
				<Badge variant="warning">
					<IconPlayerPause aria-hidden />
					Paused
				</Badge>
			) : (
				<Badge variant="success">
					<span aria-hidden className="size-1.5 rounded-full bg-current" />
					Live
				</Badge>
			)}
			<span className="min-w-0 flex-1 truncate text-[13px] font-medium">
				{bar.title}
			</span>
			<span className="text-muted-foreground font-mono text-[length:var(--m-text-footnote)] tabular-nums">
				{bar.summary}
			</span>
			<span className="text-muted-foreground flex h-10 w-9 flex-none items-center justify-center">
				<IconChevronUp aria-hidden className="size-4" />
			</span>
		</Link>
	);
}
