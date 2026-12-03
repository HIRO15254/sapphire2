import { env } from "@sapphire2/env/web";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { pendingAuthorizeUrl } from "@/features/auth/utils/login-continuation";
import { authClient } from "@/lib/auth-client";
import { runAuthRequest } from "@/shared/lib/auth-request";
import { isPreviewAutoLoginPaused } from "@/shared/lib/preview-auto-login";

const RESUMED_AUTHORIZE_KEY = "preview-auto-login-resumed";

function claimAuthorizeResume(authorizeUrl: string): boolean {
	try {
		if (sessionStorage.getItem(RESUMED_AUTHORIZE_KEY) === authorizeUrl) {
			return false;
		}
		sessionStorage.setItem(RESUMED_AUTHORIZE_KEY, authorizeUrl);
	} catch {
		return true;
	}
	return true;
}

export function usePreviewAutoLogin(): void {
	const attempted = useRef(false);
	const navigate = useNavigate();

	useEffect(() => {
		// biome-ignore lint/suspicious/noUnnecessaryConditions: The ref persists across effect invocations.
		if (attempted.current) {
			return;
		}
		if (env.VITE_PREVIEW_AUTO_LOGIN !== "true" || isPreviewAutoLoginPaused()) {
			return;
		}

		const email = env.VITE_PREVIEW_LOGIN_EMAIL;
		const password = env.VITE_PREVIEW_LOGIN_PASSWORD;
		if (!(email && password)) {
			return;
		}

		attempted.current = true;

		runAuthRequest(authClient.signIn.email({ email, password })).then(
			(outcome) => {
				if (outcome.kind === "unreachable") {
					console.error("Preview auto-login failed", outcome.cause);
					return;
				}
				if (outcome.kind === "error") {
					console.error("Preview auto-login failed", outcome.error);
					return;
				}
				const authorizeUrl = pendingAuthorizeUrl();
				if (authorizeUrl && claimAuthorizeResume(authorizeUrl)) {
					window.location.assign(authorizeUrl);
					return;
				}
				navigate({ to: "/" });
			}
		);
	}, [navigate]);
}
