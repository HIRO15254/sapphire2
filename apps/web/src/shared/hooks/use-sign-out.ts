import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import {
	AUTH_UNREACHABLE_MESSAGE,
	runAuthRequest,
} from "@/shared/lib/auth-request";
import { pausePreviewAutoLogin } from "@/shared/lib/preview-auto-login";
import { clearPersistedQueryCache } from "@/utils/trpc";

const SIGN_OUT_FAILED = "Couldn't sign out";

export function useSignOut() {
	const navigate = useNavigate();
	const [isSignOutPending, setIsSignOutPending] = useState(false);

	const onSignOut = async () => {
		if (isSignOutPending) {
			return;
		}
		setIsSignOutPending(true);
		try {
			const outcome = await runAuthRequest(authClient.signOut());
			if (outcome.kind === "unreachable") {
				toast.error(SIGN_OUT_FAILED, { description: AUTH_UNREACHABLE_MESSAGE });
				return;
			}
			await clearPersistedQueryCache().catch(() => undefined);
			if (outcome.kind === "error") {
				toast.error(SIGN_OUT_FAILED, {
					description: outcome.error.message ?? undefined,
				});
				return;
			}
			pausePreviewAutoLogin();
			navigate({ to: "/" });
		} finally {
			setIsSignOutPending(false);
		}
	};

	return { isSignOutPending, onSignOut };
}
