import { useState } from "react";
import {
	type SocialProvider,
	socialCallbackUrl,
	socialErrorCallbackUrl,
} from "@/features/auth/utils/login-continuation";
import { authClient } from "@/lib/auth-client";
import {
	AUTH_UNREACHABLE_MESSAGE,
	runAuthRequest,
} from "@/shared/lib/auth-request";

const RETRY_MESSAGE = "Try again.";

async function requestSocialSignIn(
	provider: SocialProvider
): Promise<string | null> {
	const outcome = await runAuthRequest(
		authClient.signIn.social({
			callbackURL: socialCallbackUrl(),
			errorCallbackURL: socialErrorCallbackUrl(provider),
			provider,
		})
	);
	if (outcome.kind === "unreachable") {
		return AUTH_UNREACHABLE_MESSAGE;
	}
	return outcome.kind === "error"
		? outcome.error.message || RETRY_MESSAGE
		: null;
}

export function useSocialSignIn(
	setErrorMessage: (message: string | null) => void
) {
	const [pendingProvider, setPendingProvider] = useState<SocialProvider | null>(
		null
	);

	const signInWithProvider = async (provider: SocialProvider) => {
		if (pendingProvider) {
			return;
		}
		setErrorMessage(null);
		setPendingProvider(provider);
		const failure = await requestSocialSignIn(provider);
		if (failure === null) {
			return;
		}
		setPendingProvider(null);
		setErrorMessage(failure);
	};

	return {
		onSocialSignIn: (provider: SocialProvider) => () =>
			signInWithProvider(provider),
		pendingProvider,
	};
}
