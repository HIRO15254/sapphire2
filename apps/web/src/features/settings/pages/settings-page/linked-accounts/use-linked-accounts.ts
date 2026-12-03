import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { useSignOut } from "@/shared/hooks/use-sign-out";
import {
	AUTH_UNREACHABLE_MESSAGE,
	isSessionNotFresh,
	runAuthRequest,
	SIGN_IN_AGAIN_LABEL,
	signInAgainMessage,
} from "@/shared/lib/auth-request";
import { sessionQueryOptions } from "@/shared/lib/session";

interface LinkedAccount {
	accountId: string;
	id: string;
	providerId: string;
}

export type SocialProviderId = "discord" | "google";

export const SOCIAL_PROVIDERS = [
	{ id: "google", label: "Google" },
	{ id: "discord", label: "Discord" },
] as const satisfies readonly { id: SocialProviderId; label: string }[];

const LINK_CANCELED_MESSAGE = "The sign-in was canceled. Try again.";

function linkFailureMessage(providerId: SocialProviderId, reason?: string) {
	const label = providerLabel(providerId);
	switch (reason) {
		case undefined:
		case "access_denied":
			return LINK_CANCELED_MESSAGE;
		case "email_does_not_match":
			return `Use a ${label} account with the same email as this account.`;
		case "account_already_linked_to_different_user":
			return `This ${label} account is already linked to another Sapphire 2 account.`;
		default:
			return "Try again.";
	}
}

function providerLabel(providerId: string) {
	return (
		SOCIAL_PROVIDERS.find((provider) => provider.id === providerId)?.label ??
		providerId
	);
}

function toastLinkFailure(providerId: SocialProviderId, description: string) {
	toast.error(`Couldn't link ${providerLabel(providerId)}`, {
		description,
		id: `link-error-${providerId}`,
	});
}

function onlyMethodNote(
	linkedProviderIds: ReadonlySet<string>,
	totalLinked: number
): string | null {
	if (totalLinked !== 1) {
		return null;
	}
	const only = SOCIAL_PROVIDERS.find((provider) =>
		linkedProviderIds.has(provider.id)
	);
	if (!only) {
		return null;
	}
	const other = SOCIAL_PROVIDERS.find((provider) => provider.id !== only.id);
	return `${only.label} is your only way to sign in, so it can't be unlinked. Set a password or link ${other?.label} first.`;
}

export function useLinkedAccounts() {
	const navigate = useNavigate();
	const { error: linkErrorReason, linkError } = useSearch({
		from: "/settings",
	});
	const { data: sessionState } = useQuery(sessionQueryOptions());
	const { onSignOut } = useSignOut();
	const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
	const [loading, setLoading] = useState(true);
	const [isRefreshPending, setIsRefreshPending] = useState(false);
	const [isSetPasswordOpen, setIsSetPasswordOpen] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const fetchAccounts = useCallback(async () => {
		setIsRefreshPending(true);
		const outcome = await runAuthRequest(authClient.listAccounts());
		if (outcome.kind === "ok") {
			setAccounts(outcome.data ?? []);
			setError(null);
		} else {
			setError("Couldn't load your sign-in methods.");
			setAccounts([]);
		}
		setLoading(false);
		setIsRefreshPending(false);
	}, []);

	useEffect(() => {
		fetchAccounts();
	}, [fetchAccounts]);

	useEffect(() => {
		if (!linkError) {
			return;
		}
		const timer = window.setTimeout(() => {
			toastLinkFailure(
				linkError,
				linkFailureMessage(linkError, linkErrorReason)
			);
			navigate({ replace: true, search: {}, to: "/settings" });
		});
		return () => window.clearTimeout(timer);
	}, [linkError, linkErrorReason, navigate]);

	const handleLink = async (providerId: SocialProviderId) => {
		const settingsUrl = `${window.location.origin}/settings`;
		const outcome = await runAuthRequest(
			authClient.linkSocial({
				callbackURL: settingsUrl,
				errorCallbackURL: `${settingsUrl}?linkError=${providerId}`,
				provider: providerId,
			})
		);
		if (outcome.kind === "unreachable") {
			toastLinkFailure(providerId, AUTH_UNREACHABLE_MESSAGE);
			return;
		}
		if (outcome.kind === "error") {
			toastLinkFailure(providerId, outcome.error.message || "Try again.");
		}
	};

	const handleUnlink = async (providerId: SocialProviderId) => {
		const linked = accounts.find(
			(account) => account.providerId === providerId
		);
		if (!linked) {
			return;
		}
		const outcome = await runAuthRequest(
			authClient.unlinkAccount({ accountId: linked.id })
		);
		if (outcome.kind === "error" && isSessionNotFresh(outcome.error)) {
			const label = providerLabel(providerId);
			toast.error(`Couldn't unlink ${label}`, {
				action: { label: SIGN_IN_AGAIN_LABEL, onClick: onSignOut },
				description: signInAgainMessage(`unlink ${label}`),
			});
			return;
		}
		if (outcome.kind !== "ok") {
			toast.error(`Couldn't unlink ${providerLabel(providerId)}`, {
				description:
					outcome.kind === "error"
						? (outcome.error.message ?? undefined)
						: AUTH_UNREACHABLE_MESSAGE,
			});
			return;
		}

		await fetchAccounts();
	};

	const linkedProviderIds = new Set(
		accounts.map((account) => account.providerId)
	);
	const hasCredential = linkedProviderIds.has("credential");
	const totalLinked = accounts.length;
	const linkedSocialLabels = SOCIAL_PROVIDERS.filter((provider) =>
		linkedProviderIds.has(provider.id)
	).map((provider) => provider.label);

	return {
		accounts,
		email:
			sessionState?.status === "authenticated"
				? sessionState.session.user.email
				: null,
		error,
		fetchAccounts,
		handleLink,
		handleUnlink,
		hasCredential,
		isRefreshPending,
		isSetPasswordOpen,
		linkedProviderIds,
		linkedSocialLabels,
		loading,
		note:
			onlyMethodNote(linkedProviderIds, totalLinked) ??
			"Keep at least one way to sign in. Linking opens the provider's sign-in page.",
		onLink: (providerId: SocialProviderId) => () => handleLink(providerId),
		onOpenSetPassword: () => setIsSetPasswordOpen(true),
		onSetPasswordOpenChange: setIsSetPasswordOpen,
		onUnlink: (providerId: SocialProviderId) => () => handleUnlink(providerId),
		totalLinked,
	};
}
