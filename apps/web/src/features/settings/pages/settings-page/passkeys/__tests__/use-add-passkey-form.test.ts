import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAddPasskeyForm } from "@/features/settings/pages/settings-page/passkeys/use-add-passkey-form";
import { AUTH_UNREACHABLE_MESSAGE } from "@/shared/lib/auth-request";

const DEVICE_NAME = "Chrome on macOS";

const mocks = vi.hoisted(() => ({
	addPasskey: vi.fn(),
	setAutomaticPasskeyOptOut: vi.fn(),
	signOut: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn(),
	updatePasskey: vi.fn(),
}));

vi.mock("@/shared/lib/passkey-opt-out", () => ({
	setAutomaticPasskeyOptOut: mocks.setAutomaticPasskeyOptOut,
}));

vi.mock("sonner", () => ({
	toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		passkey: {
			addPasskey: mocks.addPasskey,
			updatePasskey: mocks.updatePasskey,
		},
	},
}));

vi.mock("@/shared/hooks/use-sign-out", () => ({
	useSignOut: () => ({ isSignOutPending: false, onSignOut: mocks.signOut }),
}));

vi.mock("@/shared/lib/device-name", () => ({
	describeCurrentDevice: () => "Chrome on macOS",
}));

function renderForm() {
	const onOpenChange = vi.fn();
	const onSuccess = vi.fn();
	const { result } = renderHook(() =>
		useAddPasskeyForm({ onOpenChange, onSuccess })
	);
	return { onOpenChange, onSuccess, result };
}

async function submitWithName(
	result: ReturnType<typeof renderForm>["result"],
	name: string
) {
	act(() => {
		result.current.form.setFieldValue("name", name);
	});
	await act(async () => {
		await result.current.form.handleSubmit();
	});
}

describe("useAddPasskeyForm", () => {
	beforeEach(() => {
		mocks.addPasskey.mockReset();
		mocks.updatePasskey.mockReset();
		mocks.updatePasskey.mockResolvedValue({
			data: { status: true },
			error: null,
		});
		mocks.signOut.mockReset();
		mocks.toastSuccess.mockReset();
		mocks.toastError.mockReset();
		mocks.setAutomaticPasskeyOptOut.mockReset();
	});

	it("starts prefilled with the current device name", () => {
		const { result } = renderForm();
		expect(result.current.form.state.values).toEqual({
			name: DEVICE_NAME,
		});
	});

	it("rejects an empty name without touching the authenticator", async () => {
		const { result } = renderForm();
		await submitWithName(result, "");
		expect(mocks.addPasskey).not.toHaveBeenCalled();
		expect(result.current.form.state.isSubmitSuccessful).toBe(false);
	});

	it("rejects a whitespace-only name", async () => {
		const { result } = renderForm();
		await submitWithName(result, "   ");
		expect(mocks.addPasskey).not.toHaveBeenCalled();
	});

	it("rejects a name longer than 50 characters", async () => {
		const { result } = renderForm();
		await submitWithName(result, "a".repeat(51));
		expect(mocks.addPasskey).not.toHaveBeenCalled();
	});

	it("accepts a 50-character name", async () => {
		mocks.addPasskey.mockResolvedValue({ data: { id: "pk1" } });
		const { result } = renderForm();
		await submitWithName(result, "a".repeat(50));
		expect(mocks.addPasskey).toHaveBeenCalledTimes(1);
	});

	it("registers the passkey under the account's WebAuthn name, then labels it with the trimmed name", async () => {
		mocks.addPasskey.mockResolvedValue({ data: { id: "pk1" } });
		const { onOpenChange, onSuccess, result } = renderForm();
		await submitWithName(result, "  Pixel 9  ");

		expect(mocks.addPasskey).toHaveBeenCalledTimes(1);
		expect(mocks.addPasskey).toHaveBeenNthCalledWith(1);
		expect(mocks.updatePasskey).toHaveBeenCalledTimes(1);
		expect(mocks.updatePasskey).toHaveBeenNthCalledWith(1, {
			id: "pk1",
			name: "Pixel 9",
		});
		expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
		expect(mocks.toastSuccess).toHaveBeenNthCalledWith(1, "Passkey added");
		expect(onSuccess).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenNthCalledWith(1, false);
	});

	it("resets to the device name after a successful registration", async () => {
		mocks.addPasskey.mockResolvedValue({ data: { id: "pk1" } });
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(result.current.form.state.values).toEqual({ name: DEVICE_NAME });
	});

	it("stays silent when the user dismisses the browser prompt", async () => {
		mocks.addPasskey.mockResolvedValue({
			data: null,
			error: {
				code: "ERROR_CEREMONY_ABORTED",
				message: "Registration was cancelled",
			},
		});
		const { onOpenChange, onSuccess, result } = renderForm();
		await submitWithName(result, "Pixel 9");

		expect(mocks.toastError).not.toHaveBeenCalled();
		expect(result.current.errorMessage).toBe(
			"The request was canceled or timed out. Try again."
		);
		expect(result.current.form.state.values.name).toBe("Pixel 9");
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(onSuccess).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("stays silent when the platform passes a dismissal through", async () => {
		mocks.addPasskey.mockResolvedValue({
			data: null,
			error: {
				code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
				message: "The operation either timed out or was not allowed.",
			},
		});
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it("explains an already-registered device instead of echoing the plugin", async () => {
		mocks.addPasskey.mockResolvedValue({
			data: null,
			error: {
				code: "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED",
				message: "Previously registered",
			},
		});
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(result.current.errorMessage).toBe(
			"This device already has a passkey."
		);
	});

	it("recognizes a raw InvalidStateError as an already-registered device", async () => {
		mocks.addPasskey.mockResolvedValue({
			data: null,
			error: new DOMException("already registered", "InvalidStateError"),
		});
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(result.current.errorMessage).toBe(
			"This device already has a passkey."
		);
	});

	it("still reports a genuine registration failure", async () => {
		mocks.addPasskey.mockResolvedValue({
			data: null,
			error: {
				code: "FAILED_TO_VERIFY_REGISTRATION",
				message: "Failed to verify registration",
			},
		});
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");

		expect(result.current.errorMessage).toBe("Failed to verify registration");
	});

	it("offers to sign in again when the session is too old to add a passkey", async () => {
		mocks.addPasskey.mockResolvedValue({
			data: null,
			error: { code: "SESSION_NOT_FRESH", message: "Session is not fresh" },
		});
		const { onOpenChange, result } = renderForm();
		await submitWithName(result, "Pixel 9");

		expect(result.current.needsSignIn).toBe(true);
		expect(result.current.errorMessage).not.toBe("Session is not fresh");
		expect(onOpenChange).not.toHaveBeenCalled();
		act(() => {
			result.current.onSignInAgain();
		});
		expect(mocks.signOut).toHaveBeenCalledTimes(1);
	});

	it("opts back into the silent upgrade after a manual add", async () => {
		mocks.addPasskey.mockResolvedValue({ data: { id: "pk1" } });
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");

		expect(mocks.setAutomaticPasskeyOptOut).toHaveBeenCalledTimes(1);
		expect(mocks.setAutomaticPasskeyOptOut).toHaveBeenNthCalledWith(1, false);
	});

	it("does not opt back in when the add failed", async () => {
		mocks.addPasskey.mockResolvedValue({ data: null, error: { message: "x" } });
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");

		expect(mocks.setAutomaticPasskeyOptOut).not.toHaveBeenCalled();
	});

	it("falls back to a fixed message when the error carries none", async () => {
		mocks.addPasskey.mockResolvedValue({ data: null, error: { message: "" } });
		const { result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(result.current.errorMessage).toBe("Try again.");
	});

	it("treats a result without the stored passkey as a failure", async () => {
		mocks.addPasskey.mockResolvedValue({ data: null, error: null });
		const { onOpenChange, onSuccess, result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(result.current.errorMessage).toBe("Try again.");
		expect(onSuccess).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("tells the user the server could not be reached when the request fails to send", async () => {
		mocks.addPasskey.mockRejectedValue(new TypeError("Failed to fetch"));
		const { onSuccess, result } = renderForm();
		await submitWithName(result, "Pixel 9");
		expect(result.current.errorMessage).toBe(AUTH_UNREACHABLE_MESSAGE);
		expect(result.current.isSubmitting).toBe(false);
		expect(onSuccess).not.toHaveBeenCalled();
	});
});
