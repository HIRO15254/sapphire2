import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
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
const NETWORK_MESSAGE =
	"Couldn't reach the server. Check your connection and try again.";

function unlessReplaced(target: PasskeyEntry) {
	return (current: PasskeyEntry | null) =>
		current?.id === target.id ? null : current;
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
		try {
			const result = await authClient.passkey.listUserPasskeys();
			if (isStale()) {
				return;
			}
			if (result.error) {
				setError("Couldn't load your passkeys.");
				setPasskeys([]);
				return;
			}
			setPasskeys((result.data as PasskeyEntry[] | null) ?? []);
			setError(null);
		} catch {
			if (isStale()) {
				return;
			}
			setError("Couldn't load your passkeys.");
			setPasskeys([]);
		} finally {
			if (!isStale()) {
				setLoading(false);
				setIsRefreshPending(false);
			}
		}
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
			const result = await authClient.passkey.deletePasskey({
				id: target.id,
			});
			if (result.error) {
				toast.error(DELETE_FAILED, {
					description: result.error.message ?? undefined,
				});
				return;
			}

			toast.info("Passkey removed");
			setAutomaticPasskeyOptOut(true);
			setDeleteTarget(unlessReplaced(target));
			await refreshPasskeys();
		} catch {
			toast.error(DELETE_FAILED, { description: NETWORK_MESSAGE });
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
			const result = await authClient.passkey.updatePasskey({
				id: target.id,
				name,
			});
			if (result.error) {
				toast.error(RENAME_FAILED, {
					description: result.error.message ?? undefined,
				});
				return;
			}

			setRenameTarget(unlessReplaced(target));
			await refreshPasskeys();
		} catch {
			toast.error(RENAME_FAILED, { description: NETWORK_MESSAGE });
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
