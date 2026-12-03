import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	locationAssignCalls,
	OAUTH_AUTHORIZE_SEARCH,
	stubLocation,
} from "@/__tests__/test-utils";
import { usePreviewAutoLogin } from "@/features/auth/pages/login-page/preview-auto-login/use-preview-auto-login";
import { pausePreviewAutoLogin } from "@/shared/lib/preview-auto-login";

const REJECTED_SIGN_IN = {
	data: null,
	error: { status: 401, statusText: "Unauthorized" },
};

const mocks = vi.hoisted(() => ({
	env: {
		VITE_PREVIEW_AUTO_LOGIN: undefined as string | undefined,
		VITE_PREVIEW_LOGIN_EMAIL: undefined as string | undefined,
		VITE_PREVIEW_LOGIN_PASSWORD: undefined as string | undefined,
		VITE_SERVER_URL: "http://localhost:8787",
	},
	navigate: vi.fn(),
	signInEmail: vi.fn(),
}));

vi.mock("@sapphire2/env/web", () => ({
	env: new Proxy(mocks.env, {
		get: (target, prop) => target[prop as keyof typeof target],
	}),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => mocks.navigate,
}));

vi.mock("@/lib/auth-client", () => ({
	authClient: { signIn: { email: mocks.signInEmail } },
}));

describe("usePreviewAutoLogin", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		mocks.signInEmail.mockReset();
		mocks.navigate.mockReset();
		vi.spyOn(console, "error").mockReset();
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = undefined;
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = undefined;
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = undefined;
		sessionStorage.clear();
	});

	it("reports a rejected sign-in promise without leaking an unhandled rejection", async () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		const error = new Error("network unavailable");
		mocks.signInEmail.mockRejectedValue(error);

		renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(mocks.signInEmail).toHaveBeenCalledTimes(1));
		await waitFor(() =>
			expect(console.error).toHaveBeenCalledWith(
				"Preview auto-login failed",
				error
			)
		);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	it("does nothing when VITE_PREVIEW_AUTO_LOGIN is not 'true'", () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = undefined;
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "password";
		renderHook(() => usePreviewAutoLogin());
		expect(mocks.signInEmail).not.toHaveBeenCalled();
	});

	it("does nothing when VITE_PREVIEW_AUTO_LOGIN is the literal 'false'", () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "false";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "password";
		renderHook(() => usePreviewAutoLogin());
		expect(mocks.signInEmail).not.toHaveBeenCalled();
	});

	it("does nothing when email is missing", () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "password";
		renderHook(() => usePreviewAutoLogin());
		expect(mocks.signInEmail).not.toHaveBeenCalled();
	});

	it("does nothing when password is missing", () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		renderHook(() => usePreviewAutoLogin());
		expect(mocks.signInEmail).not.toHaveBeenCalled();
	});

	it("calls signIn.email with preview credentials when flag is 'true' and both creds present", () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: null });
		renderHook(() => usePreviewAutoLogin());
		expect(mocks.signInEmail).toHaveBeenCalledWith({
			email: "preview@example.com",
			password: "preview-pass",
		});
	});

	it("navigates to the home page when signIn returns data", async () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: { user: { id: "u1" } } });
		renderHook(() => usePreviewAutoLogin());
		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({ to: "/" })
		);
	});

	it("mid-OAuth: resumes the authorize flow instead of entering the app", async () => {
		stubLocation({ search: OAUTH_AUTHORIZE_SEARCH });
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: { user: { id: "u1" } } });
		renderHook(() => usePreviewAutoLogin());
		await waitFor(() =>
			expect(window.location.assign).toHaveBeenCalledTimes(1)
		);
		const url = new URL(locationAssignCalls()[0]?.[0] as string);
		expect(url.origin).toBe("http://localhost:8787");
		expect(url.pathname).toBe("/api/auth/oauth2/authorize");
		expect(url.searchParams.get("client_id")).toBe("c1");
		expect(url.searchParams.get("response_type")).toBe("code");
		expect(url.searchParams.get("redirect_uri")).toBe("https://claude.ai/cb");
		expect(url.searchParams.get("state")).toBe("s1");
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	it("mid-OAuth: resumes only once per authorize request, so a bouncing authorize cannot be re-assigned forever", async () => {
		stubLocation({ search: OAUTH_AUTHORIZE_SEARCH });
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: { user: { id: "u1" } } });

		const first = renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(locationAssignCalls()).toHaveLength(1));
		first.unmount();

		renderHook(() => usePreviewAutoLogin());
		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({ to: "/" })
		);
		expect(locationAssignCalls()).toHaveLength(1);
	});

	it("mid-OAuth: resumes again when the authorize request is a different one", async () => {
		stubLocation({ search: OAUTH_AUTHORIZE_SEARCH });
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: { user: { id: "u1" } } });

		const first = renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(locationAssignCalls()).toHaveLength(1));
		first.unmount();

		stubLocation({
			search: OAUTH_AUTHORIZE_SEARCH.replace("client_id=c1", "client_id=c2"),
		});
		renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(locationAssignCalls()).toHaveLength(1));
		expect(
			new URL(locationAssignCalls()[0]?.[0] as string).searchParams.get(
				"client_id"
			)
		).toBe("c2");
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	it("mid-OAuth: resumes anyway when sessionStorage is unavailable", async () => {
		stubLocation({ search: OAUTH_AUTHORIZE_SEARCH });
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("sessionStorage is disabled");
		});
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: { user: { id: "u1" } } });

		renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(locationAssignCalls()).toHaveLength(1));
		expect(
			new URL(locationAssignCalls()[0]?.[0] as string).searchParams.get(
				"client_id"
			)
		).toBe("c1");
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	it("mid-OAuth: does not resume the authorize flow when auto-login fails", async () => {
		stubLocation({ search: OAUTH_AUTHORIZE_SEARCH });
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue(REJECTED_SIGN_IN);
		renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(mocks.signInEmail).toHaveBeenCalled());
		expect(window.location.assign).not.toHaveBeenCalled();
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	it("logs a rejected sign-in and stays on the form", async () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue(REJECTED_SIGN_IN);
		renderHook(() => usePreviewAutoLogin());
		await waitFor(() =>
			expect(console.error).toHaveBeenCalledWith(
				"Preview auto-login failed",
				REJECTED_SIGN_IN.error
			)
		);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	it("stays on the form after the user signed out in this tab", () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		pausePreviewAutoLogin();
		renderHook(() => usePreviewAutoLogin());
		expect(mocks.signInEmail).not.toHaveBeenCalled();
	});

	it("attempts only once per mount (re-render does not re-trigger)", async () => {
		mocks.env.VITE_PREVIEW_AUTO_LOGIN = "true";
		mocks.env.VITE_PREVIEW_LOGIN_EMAIL = "preview@example.com";
		mocks.env.VITE_PREVIEW_LOGIN_PASSWORD = "preview-pass";
		mocks.signInEmail.mockResolvedValue({ data: { user: { id: "u1" } } });
		const { rerender } = renderHook(() => usePreviewAutoLogin());
		await waitFor(() => expect(mocks.signInEmail).toHaveBeenCalledTimes(1));
		rerender();
		await Promise.resolve();
		expect(mocks.signInEmail).toHaveBeenCalledTimes(1);
	});
});
