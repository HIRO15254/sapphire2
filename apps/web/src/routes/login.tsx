import { createFileRoute, redirect } from "@tanstack/react-router";
import { LoginPage } from "@/features/auth/pages/login-page";
import { pendingAuthorizeUrl } from "@/features/auth/utils/login-continuation";
import { resolveSession } from "@/shared/lib/session";

export const Route = createFileRoute("/login")({
	beforeLoad: async ({ context }) => {
		const state = await resolveSession(context.queryClient);
		if (state.status !== "authenticated") {
			return;
		}
		const authorizeUrl = pendingAuthorizeUrl();
		if (authorizeUrl) {
			throw redirect({ href: authorizeUrl });
		}
		throw redirect({ to: "/" });
	},
	component: LoginPage,
});
