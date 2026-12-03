import { useRouteContext } from "@tanstack/react-router";
import { useIsDesktop } from "@/shared/hooks/use-is-desktop";
import { useSignOut } from "@/shared/hooks/use-sign-out";

export function useAuthenticatedShell() {
	const isDesktop = useIsDesktop();
	const { session } = useRouteContext({ from: "__root__" });
	const email: string | null = session?.data?.user.email ?? null;
	const { isSignOutPending, onSignOut } = useSignOut();
	return { email, isDesktop, isSignOutPending, onSignOut };
}
