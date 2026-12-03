import { useEffect } from "react";
import { toast } from "sonner";
import { registerSW } from "@/shared/lib/pwa-register";

const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000;

export function usePwaUpdate() {
	useEffect(() => {
		let registration: ServiceWorkerRegistration | undefined;
		const checkForUpdate = () => {
			registration?.update().catch(() => undefined);
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") {
				checkForUpdate();
			}
		};
		const updateSW = registerSW({
			onNeedRefresh() {
				toast.info("An update is available", {
					action: { label: "Reload", onClick: () => updateSW(true) },
					duration: Number.POSITIVE_INFINITY,
					id: "pwa-update",
				});
			},
			onRegisteredSW(_swScriptUrl, swRegistration) {
				registration = swRegistration;
			},
		});
		const interval = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			window.clearInterval(interval);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, []);
}
