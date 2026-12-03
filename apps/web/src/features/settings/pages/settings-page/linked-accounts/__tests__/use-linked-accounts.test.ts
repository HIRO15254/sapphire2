import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLinkedAccounts } from "@/features/settings/pages/settings-page/linked-accounts/use-linked-accounts";
import { AUTH_UNREACHABLE_MESSAGE } from "@/shared/lib/auth-request";

const mocks = vi.hoisted(() => ({
	linkSocial: vi.fn(),
	listAccounts: vi.fn(),
	navigate: vi.fn(),
	search: {} as { error?: string; linkError?: "google" | "discord" },
	signOut: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn(),
	unlinkAccount: vi.fn(),
}));

vi.mock("@/shared/hooks/use-sign-out", () => ({
	useSignOut: () => ({ isSignOutPending: false, onSignOut: mocks.signOut }),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => mocks.navigate,
	useSearch: () => mocks.search,
}));

vi.mock("sonner", () => ({
	toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: () =>
			Promise.resolve({
				data: { user: { email: "user@example.com" } },
				error: null,
			}),
		linkSocial: mocks.linkSocial,
		listAccounts: mocks.listAccounts,
		unlinkAccount: mocks.unlinkAccount,
	},
}));

function renderLinkedAccounts() {
	const queryClient = new QueryClient();
	return renderHook(() => useLinkedAccounts(), {
		wrapper: ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client: queryClient }, children),
	});
}

describe("useLinkedAccounts", () => {
	beforeEach(() => {
		mocks.listAccounts.mockReset();
		mocks.linkSocial.mockReset();
		mocks.unlinkAccount.mockReset();
		mocks.signOut.mockReset();
		mocks.toastSuccess.mockReset();
		mocks.toastError.mockReset();
		mocks.navigate.mockReset();
		mocks.search = {};
	});

	it("starts loading with empty accounts", async () => {
		mocks.listAccounts.mockResolvedValue({ data: [] });
		const { result } = renderLinkedAccounts();
		expect(result.current.loading).toBe(true);
		expect(result.current.accounts).toEqual([]);
		await waitFor(() => expect(result.current.loading).toBe(false));
	});

	it("fetches and exposes accounts on mount", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [
				{ accountId: "a1", id: "ac1", providerId: "credential" },
				{ accountId: "a2", id: "ac2", providerId: "google" },
			],
		});
		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.accounts).toHaveLength(2);
		expect(result.current.totalLinked).toBe(2);
		expect(result.current.hasCredential).toBe(true);
		expect(result.current.linkedProviderIds.has("credential")).toBe(true);
		expect(result.current.linkedProviderIds.has("google")).toBe(true);
	});

	it("shows the load error when listAccounts answers with an error", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: null,
			error: { status: 500, statusText: "Internal Server Error" },
		});
		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.error).toBe("Couldn't load your sign-in methods.");
		expect(result.current.accounts).toEqual([]);
	});

	it("handleLink forwards the provider and callback URL", async () => {
		mocks.listAccounts.mockResolvedValue({ data: [] });
		mocks.linkSocial.mockResolvedValue({
			data: { redirect: true, url: "https://accounts.google.com" },
			error: null,
		});
		const originalLocation = window.location;
		Object.defineProperty(window, "location", {
			configurable: true,
			value: { ...originalLocation, origin: "https://app.test" },
		});

		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		await act(async () => {
			await result.current.handleLink("google");
		});
		expect(mocks.linkSocial).toHaveBeenCalledWith({
			callbackURL: "https://app.test/settings",
			errorCallbackURL: "https://app.test/settings?linkError=google",
			provider: "google",
		});

		Object.defineProperty(window, "location", {
			configurable: true,
			value: originalLocation,
		});
	});

	it("refetches accounts without a success toast after unlinking", async () => {
		mocks.listAccounts
			.mockResolvedValueOnce({
				data: [{ accountId: "a1", id: "ac1", providerId: "google" }],
			})
			.mockResolvedValueOnce({ data: [] });
		mocks.unlinkAccount.mockResolvedValue({ error: null });

		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		await act(async () => {
			await result.current.handleUnlink("google");
		});
		expect(mocks.unlinkAccount).toHaveBeenCalledWith({ accountId: "ac1" });
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		await waitFor(() => expect(result.current.accounts).toEqual([]));
	});

	it("handleUnlink on error with message: toasts and does NOT refetch", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "a1", id: "ac1", providerId: "google" }],
		});
		mocks.unlinkAccount.mockResolvedValue({
			error: { message: "Last account cannot be unlinked" },
		});

		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		const listCallCountBefore = mocks.listAccounts.mock.calls.length;
		await act(async () => {
			await result.current.handleUnlink("google");
		});
		expect(mocks.toastError).toHaveBeenCalledWith("Couldn't unlink Google", {
			description: "Last account cannot be unlinked",
		});
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.listAccounts).toHaveBeenCalledTimes(listCallCountBefore);
	});

	it("reports unlink errors without a message", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "a1", id: "ac1", providerId: "google" }],
		});
		mocks.unlinkAccount.mockResolvedValue({ error: {} });

		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		await act(async () => {
			await result.current.handleUnlink("google");
		});
		expect(mocks.toastError).toHaveBeenCalledWith("Couldn't unlink Google", {
			description: undefined,
		});
	});

	it("tells the user the server could not be reached when unlinking fails to send", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "a1", id: "ac1", providerId: "google" }],
		});
		mocks.unlinkAccount.mockRejectedValue(new TypeError("Failed to fetch"));

		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		await act(async () => {
			await result.current.handleUnlink("google");
		});
		expect(mocks.toastError).toHaveBeenCalledWith("Couldn't unlink Google", {
			description: AUTH_UNREACHABLE_MESSAGE,
		});
	});

	it("offers to sign in again when the session is too old to unlink", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [
				{ accountId: "a1", id: "ac1", providerId: "credential" },
				{ accountId: "a2", id: "ac2", providerId: "google" },
			],
		});
		mocks.unlinkAccount.mockResolvedValue({
			error: { code: "SESSION_NOT_FRESH", message: "Session is not fresh" },
		});

		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		await act(async () => {
			await result.current.handleUnlink("google");
		});
		expect(mocks.toastError).toHaveBeenCalledTimes(1);
		const [, options] = mocks.toastError.mock.calls[0] as [
			string,
			{ action: { onClick: () => void }; description: string },
		];
		expect(options.description).not.toBe("Session is not fresh");
		options.action.onClick();
		expect(mocks.signOut).toHaveBeenCalledTimes(1);
	});

	it("exposes onSetPasswordOpenChange to control isSetPasswordOpen", async () => {
		mocks.listAccounts.mockResolvedValue({ data: [] });
		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.isSetPasswordOpen).toBe(false);
		act(() => result.current.onSetPasswordOpenChange(true));
		expect(result.current.isSetPasswordOpen).toBe(true);
		act(() => result.current.onSetPasswordOpenChange(false));
		expect(result.current.isSetPasswordOpen).toBe(false);
	});

	it("reports a canceled link from the callback and removes the search parameter", async () => {
		mocks.listAccounts.mockResolvedValue({ data: [] });
		mocks.search = { linkError: "discord" };
		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(mocks.toastError).toHaveBeenCalledWith("Couldn't link Discord", {
			description: "The sign-in was canceled. Try again.",
			id: "link-error-discord",
		});
		expect(mocks.navigate).toHaveBeenCalledWith({
			replace: true,
			search: {},
			to: "/settings",
		});
	});

	it("explains a link the provider refused instead of calling it canceled", async () => {
		mocks.listAccounts.mockResolvedValue({ data: [] });
		mocks.search = { error: "email_does_not_match", linkError: "google" };
		renderLinkedAccounts();
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith("Couldn't link Google", {
				description:
					"Use a Google account with the same email as this account.",
				id: "link-error-google",
			})
		);
	});

	it("hasCredential is false when accounts contain only social providers", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [
				{ accountId: "a1", id: "ac1", providerId: "google" },
				{ accountId: "a2", id: "ac2", providerId: "discord" },
			],
		});
		const { result } = renderLinkedAccounts();
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.hasCredential).toBe(false);
	});
});
