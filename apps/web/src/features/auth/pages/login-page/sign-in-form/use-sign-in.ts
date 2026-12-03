import { useForm, useStore } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import z from "zod";
import { useSocialSignIn } from "@/features/auth/hooks/use-social-sign-in";
import { offerAutomaticPasskey } from "@/features/auth/utils/auto-register-passkey";
import {
	clearSocialSignInError,
	pendingAuthorizeUrl,
	socialSignInErrorMessage,
} from "@/features/auth/utils/login-continuation";
import { authClient } from "@/lib/auth-client";
import {
	AUTH_UNREACHABLE_MESSAGE,
	runAuthRequest,
} from "@/shared/lib/auth-request";
import { isCancelledCeremony, isPasskeySupported } from "@/shared/lib/webauthn";

const WRONG_CREDENTIALS_MESSAGE =
	"Check your email and password, or use another way to sign in.";
const RETRY_MESSAGE = "Try again.";

export function useSignIn() {
	const navigate = useNavigate({ from: "/" });
	const [isPasskeyPending, setIsPasskeyPending] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(
		socialSignInErrorMessage
	);
	const { onSocialSignIn, pendingProvider } = useSocialSignIn(setErrorMessage);

	useEffect(() => {
		clearSocialSignInError();
	}, []);

	const enterApp = () => {
		const authorizeUrl = pendingAuthorizeUrl();
		if (authorizeUrl) {
			window.location.assign(authorizeUrl);
			return false;
		}
		navigate({ to: "/" });
		return true;
	};

	const form = useForm({
		defaultValues: {
			email: "",
			password: "",
		},
		onSubmit: async ({ value, formApi }) => {
			setErrorMessage(null);
			const outcome = await runAuthRequest(
				authClient.signIn.email({
					email: value.email,
					password: value.password,
				})
			);
			if (outcome.kind === "unreachable") {
				setErrorMessage(AUTH_UNREACHABLE_MESSAGE);
				return;
			}
			if (outcome.kind === "error") {
				if (outcome.error.status === 401) {
					formApi.setFieldValue("password", "");
					setErrorMessage(WRONG_CREDENTIALS_MESSAGE);
					return;
				}
				setErrorMessage(
					outcome.error.message || outcome.error.statusText || RETRY_MESSAGE
				);
				return;
			}
			if (enterApp()) {
				offerAutomaticPasskey();
			}
		},
		validators: {
			onSubmit: z.object({
				email: z.email("Enter a valid email address"),
				password: z.string().min(8, "Use at least 8 characters"),
			}),
		},
	});
	const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		event.stopPropagation();
		form.handleSubmit();
	};
	const onFieldChange =
		(field: { handleChange: (value: string) => void }) =>
		(event: React.ChangeEvent<HTMLInputElement>) =>
			field.handleChange(event.target.value);
	const isSubmitting = useStore(form.store, (state) => state.isSubmitting);

	const onSignInWithPasskey = async () => {
		if (isPasskeyPending) {
			return;
		}

		setIsPasskeyPending(true);
		setErrorMessage(null);
		try {
			const outcome = await runAuthRequest(authClient.signIn.passkey());
			if (outcome.kind === "unreachable") {
				setErrorMessage(AUTH_UNREACHABLE_MESSAGE);
				return;
			}
			if (outcome.kind === "error") {
				if (!isCancelledCeremony(outcome.error)) {
					setErrorMessage(outcome.error.message || RETRY_MESSAGE);
				}
				return;
			}
			if (!outcome.data) {
				setErrorMessage(RETRY_MESSAGE);
				return;
			}
			enterApp();
		} finally {
			setIsPasskeyPending(false);
		}
	};

	return {
		errorMessage,
		form,
		isBusy: isSubmitting || isPasskeyPending || pendingProvider !== null,
		isPasskeyPending,
		isPasskeySupported: isPasskeySupported(),
		isSubmitting,
		onFieldChange,
		onSignInWithDiscord: onSocialSignIn("discord"),
		onSignInWithGoogle: onSocialSignIn("google"),
		onSignInWithPasskey,
		onSubmit,
		pendingProvider,
	};
}
