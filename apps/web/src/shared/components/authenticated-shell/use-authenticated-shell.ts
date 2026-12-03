import { useQuery } from "@tanstack/react-query";
import { useIsDesktop } from "@/shared/hooks/use-is-desktop";
import { useSignOut } from "@/shared/hooks/use-sign-out";
import { sessionQueryOptions } from "@/shared/lib/session";

export function useAuthenticatedShell() {
	const isDesktop = useIsDesktop();
	const { data: sessionState } = useQuery(sessionQueryOptions());
	const email =
		sessionState?.status === "authenticated"
			? sessionState.session.user.email
			: null;
	const { isSignOutPending, onSignOut } = useSignOut();
	return { email, isDesktop, isSignOutPending, onSignOut };
}
