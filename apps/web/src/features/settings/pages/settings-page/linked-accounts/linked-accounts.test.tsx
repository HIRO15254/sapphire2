import { SET_PASSWORD_MESSAGES } from "@sapphire2/api/set-password";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LinkedAccounts } from "./linked-accounts";

function renderLinkedAccounts() {
	return render(
		<QueryClientProvider client={new QueryClient()}>
			<LinkedAccounts />
		</QueryClientProvider>
	);
}

const NEW_PASSWORD_RE = /New password/u;
const CONFIRM_PASSWORD_RE = /Confirm password/u;

function setPasswordSheet() {
	return screen.getByRole("dialog", { hidden: true, name: "Set a password" });
}

const mocks = vi.hoisted(() => ({
	fetchSetPassword: vi.fn(),
	linkSocial: vi.fn(),
	listAccounts: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn(),
	unlinkAccount: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => vi.fn(),
	useSearch: () => ({}),
}));

vi.mock("@/shared/hooks/use-sign-out", () => ({
	useSignOut: () => ({ isSignOutPending: false, onSignOut: vi.fn() }),
}));

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		$fetch: mocks.fetchSetPassword,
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

vi.mock("sonner", () => ({
	toast: {
		error: mocks.toastError,
		success: mocks.toastSuccess,
	},
}));

describe("LinkedAccounts", () => {
	beforeEach(() => {
		mocks.fetchSetPassword.mockReset();
		mocks.linkSocial.mockReset();
		mocks.listAccounts.mockReset();
		mocks.toastError.mockReset();
		mocks.toastSuccess.mockReset();
		mocks.unlinkAccount.mockReset();
	});

	it("shows the set password action when credential login is not linked", async () => {
		const user = userEvent.setup();

		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "google-1", id: "1", providerId: "google" }],
		});

		renderLinkedAccounts();

		await screen.findByText("Email and password");
		expect(screen.getByRole("button", { name: "Set password" })).toBeVisible();
		expect(
			screen.getByRole("button", { name: "Unlink Google" })
		).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Set password" }));

		expect(screen.getAllByText("Set password").length).toBeGreaterThanOrEqual(
			1
		);
		expect(screen.getByLabelText(NEW_PASSWORD_RE)).toBeInTheDocument();
		expect(screen.getByLabelText(CONFIRM_PASSWORD_RE)).toBeInTheDocument();
		expect(screen.getByLabelText("Save")).toHaveAttribute(
			"form",
			"set-password-form"
		);
	});

	it("does not render the set password sheet body until opened", async () => {
		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "google-1", id: "1", providerId: "google" }],
		});

		renderLinkedAccounts();

		await screen.findByText("Email and password");
		expect(screen.queryByLabelText(NEW_PASSWORD_RE)).not.toBeInTheDocument();
	});

	it("shows an error instead of loading indefinitely when accounts cannot be loaded", async () => {
		mocks.listAccounts.mockRejectedValue(new Error("Network unavailable"));

		renderLinkedAccounts();

		expect(
			await screen.findByText("Couldn't load your sign-in methods.")
		).toBeVisible();
		expect(screen.queryByText("Loading accounts...")).not.toBeInTheDocument();
	});

	it("submits the new password via the FormSheet Save button and reloads accounts", async () => {
		const user = userEvent.setup();

		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "google-1", id: "1", providerId: "google" }],
		});
		mocks.fetchSetPassword.mockResolvedValue({ error: null });

		renderLinkedAccounts();

		await screen.findByText("Email and password");
		await user.click(screen.getByRole("button", { name: "Set password" }));

		await user.type(screen.getByLabelText(NEW_PASSWORD_RE), "supersecret1");
		await user.type(screen.getByLabelText(CONFIRM_PASSWORD_RE), "supersecret1");
		await user.click(screen.getByLabelText("Save"));

		await waitFor(() => {
			expect(mocks.fetchSetPassword).toHaveBeenCalledTimes(1);
		});
		expect(mocks.fetchSetPassword).toHaveBeenCalledWith("/set-password", {
			body: { newPassword: "supersecret1" },
			method: "POST",
		});
		expect(mocks.toastSuccess).toHaveBeenCalledWith("Password set", {
			description: "You can now sign in with your email.",
		});
		await waitFor(() => {
			expect(mocks.listAccounts).toHaveBeenCalledTimes(2);
		});
		await waitFor(() => {
			expect(setPasswordSheet()).toHaveAttribute("data-state", "closed");
		});
	});

	it("keeps the sheet and the typed password when the server rejects the password", async () => {
		const user = userEvent.setup();

		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "google-1", id: "1", providerId: "google" }],
		});
		mocks.fetchSetPassword.mockResolvedValue({
			data: null,
			error: {
				code: "INVALID_INPUT",
				field: "newPassword",
				message: SET_PASSWORD_MESSAGES.rejectedTooLong,
				status: 400,
				statusText: "Bad Request",
			},
		});

		renderLinkedAccounts();

		await screen.findByText("Email and password");
		await user.click(screen.getByRole("button", { name: "Set password" }));
		await user.type(screen.getByLabelText(NEW_PASSWORD_RE), "supersecret1");
		await user.type(screen.getByLabelText(CONFIRM_PASSWORD_RE), "supersecret1");
		await user.click(screen.getByLabelText("Save"));

		expect(
			await screen.findByText(SET_PASSWORD_MESSAGES.rejectedTooLong)
		).toBeVisible();
		expect(screen.getByLabelText(NEW_PASSWORD_RE)).toHaveValue("supersecret1");
		expect(screen.getByLabelText(NEW_PASSWORD_RE)).toHaveAttribute(
			"aria-invalid",
			"true"
		);
		expect(mocks.toastError).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.listAccounts).toHaveBeenCalledTimes(1);
	});

	it("disables Save while the password request is pending so it is sent once", async () => {
		const user = userEvent.setup();
		let respond: (value: unknown) => void = () => undefined;

		mocks.listAccounts.mockResolvedValue({
			data: [{ accountId: "google-1", id: "1", providerId: "google" }],
		});
		mocks.fetchSetPassword.mockReturnValue(
			new Promise((resolve) => {
				respond = resolve;
			})
		);

		renderLinkedAccounts();

		await screen.findByText("Email and password");
		await user.click(screen.getByRole("button", { name: "Set password" }));
		await user.type(screen.getByLabelText(NEW_PASSWORD_RE), "supersecret1");
		await user.type(screen.getByLabelText(CONFIRM_PASSWORD_RE), "supersecret1");
		await user.click(screen.getByLabelText("Save"));

		await waitFor(() => {
			expect(screen.getByLabelText("Save")).toBeDisabled();
		});
		expect(screen.getByLabelText("Save")).toHaveAttribute("aria-busy", "true");
		expect(mocks.fetchSetPassword).toHaveBeenCalledTimes(1);

		act(() => {
			respond({ data: { status: true }, error: null });
		});

		await waitFor(() => {
			expect(setPasswordSheet()).toHaveAttribute("data-state", "closed");
		});
		expect(mocks.fetchSetPassword).toHaveBeenCalledTimes(1);
		expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
	});

	it("allows unlinking a provider when another login method is available", async () => {
		const user = userEvent.setup();

		mocks.listAccounts.mockResolvedValue({
			data: [
				{ accountId: "credential-1", id: "1", providerId: "credential" },
				{ accountId: "google-1", id: "2", providerId: "google" },
			],
		});
		mocks.unlinkAccount.mockResolvedValue({ error: null });

		renderLinkedAccounts();

		await user.click(
			await screen.findByRole("button", { name: "Unlink Google" })
		);

		await waitFor(() => {
			expect(mocks.unlinkAccount).toHaveBeenCalledWith({ accountId: "2" });
		});
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});
});
