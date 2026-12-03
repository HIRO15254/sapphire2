import { IconDeviceMobile, IconLogout } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { LiveMiniBar } from "@/features/live/components/live-mini-bar";
import {
	UpdateNotesProvider,
	UpdateNotesSheet,
} from "@/features/update-notes/components/update-notes-sheet";
import { MobileNav } from "@/shared/components/authenticated-shell/mobile-nav";
import { OnlineStatusBar } from "@/shared/components/authenticated-shell/online-status-bar";
import { Button } from "@/shared/components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/shared/components/ui/empty";
import { Spinner } from "@/shared/components/ui/spinner";
import { useAuthenticatedShell } from "./use-authenticated-shell";

export function AuthenticatedShell({ children }: { children: ReactNode }) {
	const { email, isDesktop, isSignOutPending, onSignOut, showNav } =
		useAuthenticatedShell();

	if (isDesktop) {
		return (
			<Empty className="bg-background min-h-svh p-6">
				<EmptyHeader>
					<EmptyMedia>
						<IconDeviceMobile aria-hidden />
					</EmptyMedia>
					<EmptyTitle>Use on your phone</EmptyTitle>
					<EmptyDescription>
						This app is optimized for mobile. Open it on a smartphone to
						continue.
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent className="flex-col items-center">
					{email ? (
						<EmptyDescription>Signed in as {email}</EmptyDescription>
					) : null}
					<Button
						aria-busy={isSignOutPending}
						disabled={isSignOutPending}
						onClick={onSignOut}
						type="button"
						variant="outline"
					>
						{isSignOutPending ? <Spinner /> : <IconLogout aria-hidden />}
						Sign out
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	return (
		<UpdateNotesProvider>
			<div className="bg-background text-foreground flex h-svh flex-col">
				<OnlineStatusBar />
				<div className="min-h-0 flex-1 overflow-auto">{children}</div>
				<LiveMiniBar />
				{showNav ? <MobileNav /> : null}
				<UpdateNotesSheet />
			</div>
		</UpdateNotesProvider>
	);
}
