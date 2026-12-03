import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useLiveLanding } from "@/features/live/hooks/use-live-landing";
import { isCockpitPath } from "@/features/live/utils/live-entry";
import { useIsDesktop } from "@/shared/hooks/use-is-desktop";
import { useKeyboardOpen } from "@/shared/hooks/use-keyboard-open";
import { useSignOut } from "@/shared/hooks/use-sign-out";
import { sessionQueryOptions } from "@/shared/lib/session";

export function useAuthenticatedShell() {
	const isDesktop = useIsDesktop();
	const { pathname } = useLocation();
	const isKeyboardOpen = useKeyboardOpen();
	useLiveLanding();
	const { data: sessionState } = useQuery(sessionQueryOptions());
	const email =
		sessionState?.status === "authenticated"
			? sessionState.session.user.email
			: null;
	const { isSignOutPending, onSignOut } = useSignOut();
	return {
		email,
		isDesktop,
		isSignOutPending,
		onSignOut,
		showNav: !(isKeyboardOpen && isCockpitPath(pathname)),
	};
}
