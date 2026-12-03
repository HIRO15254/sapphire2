import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOnlineStatusBar } from "@/shared/components/authenticated-shell/online-status-bar/use-online-status-bar";

const mocks = vi.hoisted(() => ({
	onlineStatus: true,
}));

vi.mock("@/shared/hooks/use-online-status", () => ({
	useOnlineStatus: () => mocks.onlineStatus,
}));

describe("useOnlineStatusBar", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		mocks.onlineStatus = true;
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("starts hidden when initially online and never went offline", () => {
		const { result } = renderHook(() => useOnlineStatusBar());
		expect(result.current.displayState).toBe("hidden");
	});

	it("transitions to 'offline' when offline", () => {
		mocks.onlineStatus = false;
		const { result } = renderHook(() => useOnlineStatusBar());
		expect(result.current.displayState).toBe("offline");
	});

	it("shows 'back-online' when coming back online with no mutations, then fades to hidden after 2s", () => {
		mocks.onlineStatus = false;
		const { result, rerender } = renderHook(() => useOnlineStatusBar());
		expect(result.current.displayState).toBe("offline");

		mocks.onlineStatus = true;
		rerender();
		expect(result.current.displayState).toBe("back-online");

		act(() => {
			vi.advanceTimersByTime(2000);
		});
		expect(result.current.displayState).toBe("hidden");
	});

	it("goes offline again, clears any pending fade", () => {
		mocks.onlineStatus = false;
		const { result, rerender } = renderHook(() => useOnlineStatusBar());
		mocks.onlineStatus = true;
		rerender();
		expect(result.current.displayState).toBe("back-online");

		mocks.onlineStatus = false;
		rerender();
		expect(result.current.displayState).toBe("offline");

		act(() => {
			vi.advanceTimersByTime(2000);
		});
		expect(result.current.displayState).toBe("offline");
	});
});
