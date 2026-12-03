import { useState } from "react";
import {
	type SocialProvider,
	socialCallbackUrl,
	socialErrorCallbackUrl,
} from "@/features/auth/utils/login-continuation";
import { authClient } from "@/lib/auth-client";

const RETRY_MESSAGE = "Try again.";

async function requestSocialSignIn(
	provider: SocialProvider
): Promise<string | null> {
	try {
		const result = await authClient.signIn.social({
			callbackURL: socialCallbackUrl(),
			errorCallbackURL: socialErrorCallbackUrl(provider),
			provider,
		});
		return result.error ? result.error.message || RETRY_MESSAGE : null;
	} catch {
		return RETRY_MESSAGE;
	}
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
