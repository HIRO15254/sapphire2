import { QueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { stubLocation } from "./test-utils";

const mocks = vi.hoisted(() => ({
	env: { VITE_SERVER_URL: "http://localhost:8787" },
	getSession: vi.fn(),
	redirect: vi.fn((input: unknown) => {
		const err = new Error("redirect");
		(err as Error & { redirectTo?: unknown }).redirectTo = input;
		return err;
	}),
}));

vi.mock("@sapphire2/env/web", () => ({
	env: new Proxy(mocks.env, {
		get: (target, prop) => target[prop as keyof typeof target],
	}),
}));

vi.mock("@tanstack/react-router", () => ({
	createFileRoute:
		() => (options: { beforeLoad?: unknown; component: ComponentType }) => ({
			options,
		}),
	redirect: mocks.redirect,
}));

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: mocks.getSession,
	},
}));

vi.mock("@/features/auth/pages/login-page/preview-auto-login", () => ({
	PreviewAutoLogin: () => <div>Preview Auto Login</div>,
}));

vi.mock("@/features/auth/pages/login-page/sign-in-form", () => ({
	default: ({ onSwitchToSignUp }: { onSwitchToSignUp: () => void }) => (
		<div>
			<p>Sign In Form</p>
			<button onClick={onSwitchToSignUp} type="button">
				Switch To Sign Up
			</button>
		</div>
	),
}));

vi.mock("@/features/auth/pages/login-page/sign-up-form", () => ({
	default: ({ onSwitchToSignIn }: { onSwitchToSignIn: () => void }) => (
		<div>
			<p>Sign Up Form</p>
			<button onClick={onSwitchToSignIn} type="button">
				Switch To Sign In
			</button>
		</div>
	),
}));

let routeModule: typeof import("@/routes/login");

describe("LoginRoute", () => {
	beforeAll(async () => {
		routeModule = await import("@/routes/login");
	});

	beforeEach(() => {
		mocks.getSession.mockReset();
		mocks.redirect.mockClear();
	});

	it("renders preview auto login and defaults to sign in", () => {
		const Component = routeModule.Route.options.component as ComponentType;

		render(<Component />);

		expect(screen.getByText("Preview Auto Login")).toBeInTheDocument();
		expect(screen.getByText("Sign In Form")).toBeInTheDocument();
	});

	it("switches between sign up and sign in", async () => {
		const Component = routeModule.Route.options.component as ComponentType;
		const user = userEvent.setup();

		render(<Component />);

		await user.click(screen.getByRole("button", { name: "Switch To Sign Up" }));
		expect(screen.getByText("Sign Up Form")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Switch To Sign In" }));
		expect(screen.getByText("Sign In Form")).toBeInTheDocument();
	});

	describe("beforeLoad guard", () => {
		const beforeLoad = () =>
			(
				routeModule.Route.options.beforeLoad as (context: {
					context: { queryClient: QueryClient };
				}) => Promise<unknown>
			)({ context: { queryClient: new QueryClient() } });

		it("redirects to the home page when a session already exists", async () => {
			mocks.getSession.mockResolvedValue({
				data: { user: { id: "u1" } },
				error: null,
			});
			stubLocation({ search: "?foo=bar" });

			await expect(beforeLoad()).rejects.toThrow("redirect");
			expect(mocks.redirect).toHaveBeenCalledWith({ to: "/" });
		});

		it("resumes a pending authorize flow with the raw query values", async () => {
			mocks.getSession.mockResolvedValue({
				data: { user: { id: "u1" } },
				error: null,
			});
			stubLocation({
				search:
					"?client_id=c1&response_type=code&state=8423917&nonce=true&resource=https%3A%2F%2Fa%2Fmcp&resource=https%3A%2F%2Fb%2Fmcp",
			});

			await expect(beforeLoad()).rejects.toThrow("redirect");
			const [input] = mocks.redirect.mock.lastCall ?? [];
			const { href } = input as { href: string };
			const url = new URL(href);
			expect(`${url.origin}${url.pathname}`).toBe(
				"http://localhost:8787/api/auth/oauth2/authorize"
			);
			expect(url.searchParams.get("state")).toBe("8423917");
			expect(url.searchParams.get("nonce")).toBe("true");
			expect(url.searchParams.getAll("resource")).toEqual([
				"https://a/mcp",
				"https://b/mcp",
			]);
		});

		it("shows the form when there is no session", async () => {
			mocks.getSession.mockResolvedValue({ data: null, error: null });
			stubLocation({ search: "?client_id=c1&response_type=code" });

			await expect(beforeLoad()).resolves.toBeUndefined();
			expect(mocks.redirect).not.toHaveBeenCalled();
		});

		it("shows the form instead of an error screen when the server is unreachable", async () => {
			mocks.getSession.mockRejectedValue(new TypeError("Failed to fetch"));

			await expect(beforeLoad()).resolves.toBeUndefined();
			expect(mocks.redirect).not.toHaveBeenCalled();
		});
	});
});
