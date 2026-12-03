import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	locationAssignCalls,
	OAUTH_AUTHORIZE_SEARCH,
	stubLocation,
} from "@/__tests__/test-utils";
import { AUTH_UNREACHABLE_MESSAGE } from "@/shared/lib/auth-request";
import { useSignIn } from "../use-sign-in";

const mocks = vi.hoisted(() => ({
	email: vi.fn(),
	navigate: vi.fn(),
	offer: vi.fn(),
	passkey: vi.fn(),
	social: vi.fn(),
}));
vi.mock("@sapphire2/env/web", () => ({
	env: { VITE_SERVER_URL: "http://localhost:8787" },
}));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => mocks.navigate,
}));
vi.mock("@/features/auth/utils/auto-register-passkey", () => ({
	offerAutomaticPasskey: mocks.offer,
}));
vi.mock("@/lib/auth-client", () => ({
	authClient: {
		signIn: {
			email: mocks.email,
			passkey: mocks.passkey,
			social: mocks.social,
		},
	},
}));

describe("useSignIn", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});
	async function submit(result: { current: ReturnType<typeof useSignIn> }) {
		act(() => {
			result.current.form.setFieldValue("email", "user@example.com");
			result.current.form.setFieldValue("password", "password123");
		});
		await act(async () => {
			await result.current.form.handleSubmit();
		});
	}
	it("enters the app and offers a passkey after password sign-in", async () => {
		mocks.email.mockResolvedValue({ data: { user: {} }, error: null });
		const { result } = renderHook(() => useSignIn());
		await submit(result);
		expect(mocks.navigate).toHaveBeenCalledWith({ to: "/" });
		expect(mocks.offer).toHaveBeenCalledTimes(1);
	});
	it("resumes OAuth without offering a passkey", async () => {
		stubLocation({ search: OAUTH_AUTHORIZE_SEARCH });
		mocks.email.mockResolvedValue({ data: { user: {} }, error: null });
		const { result } = renderHook(() => useSignIn());
		await submit(result);
		const url = new URL(locationAssignCalls()[0]?.[0] as string);
		expect(url.origin + url.pathname).toBe(
			"http://localhost:8787/api/auth/oauth2/authorize"
		);
		expect(url.searchParams.get("client_id")).toBe("c1");
		expect(url.searchParams.get("state")).toBe("s1");
		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.offer).not.toHaveBeenCalled();
	});
	it("surfaces failures without offering a passkey", async () => {
		mocks.email.mockResolvedValue({
			data: null,
			error: { message: "Unavailable", status: 503 },
		});
		const { result } = renderHook(() => useSignIn());
		await submit(result);
		expect(result.current.errorMessage).toBe("Unavailable");
		expect(mocks.offer).not.toHaveBeenCalled();
	});
	it("tells the user the server could not be reached when the request fails", async () => {
		mocks.email.mockRejectedValue(new TypeError("Failed to fetch"));
		const { result } = renderHook(() => useSignIn());
		await submit(result);
		expect(result.current.errorMessage).toBe(AUTH_UNREACHABLE_MESSAGE);
		expect(result.current.isSubmitting).toBe(false);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});
	it("keeps a cancelled passkey ceremony silent", async () => {
		mocks.passkey.mockResolvedValue({
			data: null,
			error: { code: "AUTH_CANCELLED", message: "Auth cancelled" },
		});
		const { result } = renderHook(() => useSignIn());
		await act(async () => {
			await result.current.onSignInWithPasskey();
		});
		expect(result.current.errorMessage).toBeNull();
		expect(mocks.navigate).not.toHaveBeenCalled();
	});
	it("guards an in-flight passkey ceremony and does not offer an upgrade", async () => {
		const { promise, resolve } = Promise.withResolvers<unknown>();
		mocks.passkey.mockReturnValue(promise);
		const { result } = renderHook(() => useSignIn());
		let first: Promise<void> | undefined;
		act(() => {
			first = result.current.onSignInWithPasskey();
		});
		await waitFor(() => expect(result.current.isPasskeyPending).toBe(true));
		await act(async () => {
			await result.current.onSignInWithPasskey();
		});
		expect(mocks.passkey).toHaveBeenCalledTimes(1);
		await act(async () => {
			resolve({ data: { session: {} }, error: null });
			await first;
		});
		expect(mocks.navigate).toHaveBeenCalledWith({ to: "/" });
		expect(mocks.offer).not.toHaveBeenCalled();
	});
	it("reports passkey failures", async () => {
		mocks.passkey.mockResolvedValue({
			data: null,
			error: { message: "No passkey available" },
		});
		const { result } = renderHook(() => useSignIn());
		await act(async () => {
			await result.current.onSignInWithPasskey();
		});
		expect(result.current.errorMessage).toBe("No passkey available");
	});
	it("preserves OAuth continuation for social sign-in", async () => {
		stubLocation({
			origin: "https://app.test",
			search: OAUTH_AUTHORIZE_SEARCH,
		});
		mocks.social.mockResolvedValue({ error: null });
		const { result } = renderHook(() => useSignIn());
		await act(async () => {
			await result.current.onSignInWithGoogle();
		});
		expect(mocks.social).toHaveBeenCalledWith({
			callbackURL: `https://app.test/login${OAUTH_AUTHORIZE_SEARCH}`,
			errorCallbackURL: `https://app.test/login${OAUTH_AUTHORIZE_SEARCH}&socialError=google`,
			provider: "google",
		});
	});
	it("explains an unlinked social account when the provider sends the user back", () => {
		stubLocation({
			origin: "https://app.test",
			search: "?socialError=google&error=account_not_linked",
		});
		const { result } = renderHook(() => useSignIn());
		expect(result.current.errorMessage).toBe(
			"This email is already registered. Sign in the way you did before, then link Google in Settings."
		);
	});
	it("drops the social error from the address bar so it does not come back", () => {
		window.history.replaceState(
			null,
			"",
			"/login?client_id=c1&response_type=code&socialError=google&error=account_not_linked"
		);
		const first = renderHook(() => useSignIn());
		expect(first.result.current.errorMessage).toContain("link Google");
		expect(window.location.search).toBe("?client_id=c1&response_type=code");
		first.unmount();

		const second = renderHook(() => useSignIn());
		expect(second.result.current.errorMessage).toBeNull();
		window.history.replaceState(null, "", "/");
	});
});
