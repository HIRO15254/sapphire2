import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import {
	AUTH_UNREACHABLE_MESSAGE,
	type AuthRequestOutcome,
	runAuthRequest,
} from "@/shared/lib/auth-request";
import { setAutomaticPasskeyOptOut } from "@/shared/lib/passkey-opt-out";
import { isPasskeySupported } from "@/shared/lib/webauthn";

export interface PasskeyEntry {
	backedUp?: boolean;
	createdAt: Date | string;
	id: string;
	name?: string | null;
}

const DELETE_FAILED = "Couldn't remove the passkey";
const RENAME_FAILED = "Couldn't rename the passkey";

function unlessReplaced(target: PasskeyEntry) {
	return (current: PasskeyEntry | null) =>
		current?.id === target.id ? null : current;
}

function failureDescription(
	outcome: AuthRequestOutcome<unknown, { message?: string | null }>
): string | undefined {
	if (outcome.kind === "unreachable") {
		return AUTH_UNREACHABLE_MESSAGE;
	}
	return outcome.kind === "error"
		? (outcome.error.message ?? undefined)
		: undefined;
}

export function usePasskeys() {
	const [passkeys, setPasskeys] = useState<PasskeyEntry[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [isAddOpen, setIsAddOpen] = useState(false);
	const [menuTarget, setMenuTarget] = useState<PasskeyEntry | null>(null);
	const [renameTarget, setRenameTarget] = useState<PasskeyEntry | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<PasskeyEntry | null>(null);
	const [isDeletePending, setIsDeletePending] = useState(false);
	const [isRenamePending, setIsRenamePending] = useState(false);
	const [isRefreshPending, setIsRefreshPending] = useState(false);
	const latestRefresh = useRef(0);

	const refreshPasskeys = useCallback(async () => {
		latestRefresh.current += 1;
		const sequence = latestRefresh.current;
		const isStale = () => sequence !== latestRefresh.current;
		setIsRefreshPending(true);
		const outcome = await runAuthRequest(authClient.passkey.listUserPasskeys());
		if (isStale()) {
			return;
		}
		if (outcome.kind === "ok") {
			setPasskeys((outcome.data as PasskeyEntry[] | null) ?? []);
			setError(null);
		} else {
			setError("Couldn't load your passkeys.");
			setPasskeys([]);
		}
		setLoading(false);
		setIsRefreshPending(false);
	}, []);

	useEffect(() => {
		refreshPasskeys();
	}, [refreshPasskeys]);

	const onDeletePasskey = async () => {
		const target = deleteTarget;
		if (!target || isDeletePending) {
			return;
		}

		setIsDeletePending(true);
		try {
			const outcome = await runAuthRequest(
				authClient.passkey.deletePasskey({ id: target.id })
			);
			if (outcome.kind !== "ok") {
				toast.error(DELETE_FAILED, {
					description: failureDescription(outcome),
				});
				return;
			}

			toast.info("Passkey removed");
			setAutomaticPasskeyOptOut(true);
			setDeleteTarget(unlessReplaced(target));
			await refreshPasskeys();
		} finally {
			setIsDeletePending(false);
		}
	};

	const onRenamePasskey = async (name: string) => {
		const target = renameTarget;
		if (!target || isRenamePending) {
			return;
		}

		setIsRenamePending(true);
		try {
			const outcome = await runAuthRequest(
				authClient.passkey.updatePasskey({ id: target.id, name })
			);
			if (outcome.kind !== "ok") {
				toast.error(RENAME_FAILED, {
					description: failureDescription(outcome),
				});
				return;
			}

			setRenameTarget(unlessReplaced(target));
			await refreshPasskeys();
		} finally {
			setIsRenamePending(false);
		}
	};

	return {
		deleteTarget,
		error,
		isAddOpen,
		isDeletePending,
		isPasskeySupported: isPasskeySupported(),
		isRefreshPending,
		isRenamePending,
		loading,
		menuTarget,
		onAddOpenChange: setIsAddOpen,
		onCancelDelete: () => setDeleteTarget(null),
		onCloseMenu: () => setMenuTarget(null),
		onDeleteOpenChange: (open: boolean) => {
			if (!open) {
				setDeleteTarget(null);
			}
		},
		onDeletePasskey,
		onDeleteTargetChange: setDeleteTarget,
		onMenuOpenChange: (open: boolean) => {
			if (!open) {
				setMenuTarget(null);
			}
		},
		onMenuTargetChange: setMenuTarget,
		onOpenAdd: () => setIsAddOpen(true),
		onRemoveFromMenu: () => {
			setDeleteTarget(menuTarget);
			setMenuTarget(null);
		},
		onRenameFromMenu: () => {
			setRenameTarget(menuTarget);
			setMenuTarget(null);
		},
		onRenameOpenChange: (open: boolean) => {
			if (!open) {
				setRenameTarget(null);
			}
		},
		onRenamePasskey,
		onRenameTargetChange: setRenameTarget,
		onSelectPasskey: (entry: PasskeyEntry) => () => setMenuTarget(entry),
		passkeys,
		refreshPasskeys,
		renameTarget,
		totalPasskeys: passkeys.length,
	};
}
