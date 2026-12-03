import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { runAuthRequest } from "@/shared/lib/auth-request";
import { describeCurrentDevice } from "@/shared/lib/device-name";
import { isAutomaticPasskeyOptedOut } from "@/shared/lib/passkey-opt-out";
import { supportsAutomaticPasskeyRegistration } from "@/shared/lib/webauthn";

export async function autoRegisterPasskey(): Promise<boolean> {
	try {
		if (isAutomaticPasskeyOptedOut()) {
			return false;
		}
		if (!(await supportsAutomaticPasskeyRegistration())) {
			return false;
		}
		const outcome = await runAuthRequest(
			authClient.passkey.addPasskey({ useAutoRegister: true })
		);
		if (outcome.kind !== "ok" || !outcome.data) {
			return false;
		}
		await runAuthRequest(
			authClient.passkey.updatePasskey({
				id: outcome.data.id,
				name: describeCurrentDevice(),
			})
		);
		return true;
	} catch {
		return false;
	}
}

export function offerAutomaticPasskey(): void {
	autoRegisterPasskey().then((registered) => {
		if (registered) {
			toast.success("Passkey saved for this device");
		}
	});
}
