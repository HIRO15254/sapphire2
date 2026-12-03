const PAUSED_KEY = "preview-auto-login-paused";

export function pausePreviewAutoLogin(): boolean {
	try {
		sessionStorage.setItem(PAUSED_KEY, "true");
		return true;
	} catch {
		return false;
	}
}

export function isPreviewAutoLoginPaused(): boolean {
	try {
		return sessionStorage.getItem(PAUSED_KEY) === "true";
	} catch {
		return false;
	}
}
