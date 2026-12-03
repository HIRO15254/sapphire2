import { QueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RootComponent, Route } from "../routes/__root";

const mocks = vi.hoisted(() => ({
	getSession: vi.fn(),
	redirect: vi.fn((input: unknown) => {
		const err = new Error("redirect");
		(err as Error & { redirectTo?: unknown }).redirectTo = input;
		return err;
	}),
	useLocation: vi.fn(() => ({ pathname: "/settings" })),
}));

vi.mock("@tanstack/react-router", () => ({
	createRootRouteWithContext: () => (options: unknown) => options,
	Outlet: () => <div>Outlet Content</div>,
	redirect: mocks.redirect,
	useLocation: mocks.useLocation,
}));

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: mocks.getSession,
	},
}));

vi.mock("@/shared/hooks/use-pwa-update", () => ({
	usePwaUpdate: vi.fn(),
}));

vi.mock(
	"@/shared/components/authenticated-shell/use-authenticated-shell",
	() => ({
		useAuthenticatedShell: () => ({ isDesktop: false, showNav: true }),
	})
);

vi.mock("@/features/live/components/live-mini-bar", () => ({
	LiveMiniBar: () => null,
}));

vi.mock("@/shared/components/authenticated-shell/mobile-nav", () => ({
	MobileNav: () => <div>Mobile Nav</div>,
}));

vi.mock("@/shared/components/authenticated-shell/online-status-bar", () => ({
	OnlineStatusBar: () => <div>Online Status</div>,
}));

vi.mock("@/shared/components/theme-provider", () => ({
	ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/shared/components/ui/sonner", () => ({
	Toaster: () => <div>Toaster</div>,
}));

vi.mock("@/features/update-notes/components/update-notes-sheet", () => ({
	UpdateNotesProvider: ({ children }: { children: ReactNode }) => (
		<>{children}</>
	),
	UpdateNotesSheet: () => <div>Update Notes Sheet</div>,
}));

describe("RootComponent", () => {
	beforeEach(() => {
		mocks.getSession.mockReset();
		mocks.redirect.mockClear();
		mocks.useLocation.mockReturnValue({ pathname: "/settings" });
	});

	it("renders the authenticated shell away from login", () => {
		render(<RootComponent />);

		expect(screen.getByText("Mobile Nav")).toBeInTheDocument();
		expect(screen.getByText("Outlet Content")).toBeInTheDocument();
	});

	it("skips the authenticated shell on /login", () => {
		mocks.useLocation.mockReturnValue({ pathname: "/login" });

		render(<RootComponent />);

		expect(screen.queryByText("Mobile Nav")).not.toBeInTheDocument();
		expect(screen.getByText("Outlet Content")).toBeInTheDocument();
	});
});

describe("Root route beforeLoad guard", () => {
	interface GuardContext {
		context: { queryClient: QueryClient };
		location: { pathname: string };
		preload: boolean;
	}
	const { beforeLoad } = Route as unknown as {
		beforeLoad: (ctx: GuardContext) => Promise<unknown>;
	};
	let queryClient: QueryClient;
	const navigate = (pathname: string, preload = false) =>
		beforeLoad({ context: { queryClient }, location: { pathname }, preload });

	beforeEach(() => {
		mocks.getSession.mockReset();
		mocks.redirect.mockClear();
		queryClient = new QueryClient();
	});

	it("does not check the session on /login or for a preload", async () => {
		await navigate("/login");
		await navigate("/settings", true);

		expect(mocks.getSession).not.toHaveBeenCalled();
	});

	it("redirects to /login when the server reports no session", async () => {
		mocks.getSession.mockResolvedValue({ data: null, error: null });

		await expect(navigate("/settings")).rejects.toThrow("redirect");
		expect(mocks.redirect).toHaveBeenCalledWith({ to: "/login" });
	});

	it("keeps a signed-in user in the app", async () => {
		mocks.getSession.mockResolvedValue({
			data: { user: { id: "u1" } },
			error: null,
		});

		await expect(navigate("/settings")).resolves.toBeUndefined();
		expect(mocks.redirect).not.toHaveBeenCalled();
	});

	it("keeps the user in the app when get-session answers with a server error", async () => {
		mocks.getSession.mockResolvedValue({
			data: null,
			error: { status: 500, statusText: "Internal Server Error" },
		});

		await expect(navigate("/settings")).resolves.toBeUndefined();
		expect(mocks.redirect).not.toHaveBeenCalled();
	});

	it("keeps the user in the app when the server is unreachable while the browser reports online", async () => {
		Object.defineProperty(window.navigator, "onLine", {
			configurable: true,
			value: true,
		});
		mocks.getSession.mockRejectedValue(new TypeError("Failed to fetch"));

		await expect(navigate("/settings")).resolves.toBeUndefined();
		expect(mocks.redirect).not.toHaveBeenCalled();
	});

	it("reuses a signed-in session across navigations instead of refetching it", async () => {
		mocks.getSession.mockResolvedValue({
			data: { user: { id: "u1" } },
			error: null,
		});

		await navigate("/");
		await navigate("/more");
		await navigate("/settings");

		expect(mocks.getSession).toHaveBeenCalledTimes(1);
	});

	it("checks again after a signed-out answer, so a sign-in is seen on the next navigation", async () => {
		mocks.getSession.mockResolvedValueOnce({ data: null, error: null });
		await expect(navigate("/")).rejects.toThrow("redirect");

		mocks.getSession.mockResolvedValueOnce({
			data: { user: { id: "u1" } },
			error: null,
		});
		await expect(navigate("/")).resolves.toBeUndefined();
		expect(mocks.getSession).toHaveBeenCalledTimes(2);
	});
});
