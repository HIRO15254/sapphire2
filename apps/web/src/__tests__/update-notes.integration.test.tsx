import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { initTRPC } from "@trpc/server";
import { setupServer } from "msw/node";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import z from "zod";
import { AboutSection } from "@/features/settings/pages/settings-page/about-section";
import {
	UpdateNotesProvider,
	UpdateNotesSheet,
} from "@/features/update-notes/components/update-notes-sheet";
import { trpcHttpHandler } from "./integration";
import { createTestQueryClient } from "./test-utils";

vi.mock("@sapphire2/env/web", () => ({
	env: { VITE_SERVER_URL: "http://localhost:8787" },
}));

vi.mock("@/features/update-notes/constants", () => ({
	LATEST_VERSION: "v2.0.0",
	UPDATE_NOTES: [
		{
			changes: [{ items: ["Faster sessions"], section: "Improvements" }],
			releasedAt: "2026-05-02",
			title: "Second release",
			version: "v2.0.0",
		},
		{
			changes: [{ items: ["First sessions"], section: "New Features" }],
			releasedAt: "2026-04-11",
			title: "First release",
			version: "v1.0.0",
		},
	],
}));

const LATEST_ROW = /v2\.0\.0/u;
const OLDER_ROW = /v1\.0\.0/u;
const UPDATE_NOTES_BUTTON = /Update notes/u;

const t = initTRPC.create();
let viewed: string[] = [];
let listGate: Promise<void> | undefined;
const router = t.router({
	updateNoteView: t.router({
		list: t.procedure.query(async () => {
			if (listGate) {
				await listGate;
			}
			return viewed.map((version) => ({ version }));
		}),
		markViewed: t.procedure
			.input(z.object({ version: z.string() }))
			.mutation(({ input }) => {
				if (!viewed.includes(input.version)) {
					viewed.push(input.version);
				}
				return { version: input.version };
			}),
	}),
});
const server = setupServer(trpcHttpHandler("http://localhost:8787", router));

function renderUpdateNotes() {
	return render(
		<QueryClientProvider client={createTestQueryClient()}>
			<style>{"* { animation-name: none !important; }"}</style>
			<UpdateNotesProvider>
				<AboutSection />
				<UpdateNotesSheet />
			</UpdateNotesProvider>
		</QueryClientProvider>
	);
}

function sheet() {
	return screen.getByRole("dialog", { name: "Update notes" });
}

function aboutButton() {
	return screen.getByRole("button", { name: UPDATE_NOTES_BUTTON });
}

describe("update notes", () => {
	beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
	beforeEach(() => {
		viewed = [];
		listGate = undefined;
	});
	afterEach(() => server.resetHandlers());
	afterAll(() => server.close());

	it("opens on a new release with that release expanded and marked new, then stops calling it new", async () => {
		viewed = ["v1.0.0"];
		const user = userEvent.setup();
		renderUpdateNotes();

		const latest = await within(await screen.findByRole("dialog")).findByRole(
			"button",
			{ name: LATEST_ROW }
		);
		expect(latest).toHaveAttribute("aria-expanded", "true");
		expect(latest).toHaveTextContent("New");
		expect(within(sheet()).getByText("Faster sessions")).toBeVisible();
		await waitFor(() => expect(viewed).toContain("v2.0.0"));

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(aboutButton()).not.toHaveTextContent("New");

		await user.click(aboutButton());
		const reopened = within(await screen.findByRole("dialog")).getByRole(
			"button",
			{ name: LATEST_ROW }
		);
		expect(reopened).toHaveAttribute("aria-expanded", "false");
		expect(reopened).not.toHaveTextContent("New");
	});

	it("keeps an older release marked new until the sheet is opened again after reading it", async () => {
		viewed = ["v2.0.0"];
		const user = userEvent.setup();
		renderUpdateNotes();

		await waitFor(() => expect(aboutButton()).toHaveTextContent("New"));
		await user.click(aboutButton());
		const older = within(await screen.findByRole("dialog")).getByRole(
			"button",
			{ name: OLDER_ROW }
		);
		expect(older).toHaveTextContent("New");

		await user.click(older);
		expect(within(sheet()).getByText("First sessions")).toBeVisible();
		expect(older).toHaveTextContent("New");
		await waitFor(() => expect(viewed).toContain("v1.0.0"));

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(aboutButton()).not.toHaveTextContent("New");
	});

	it("shows no new badge while the viewed list is still loading", async () => {
		viewed = ["v2.0.0"];
		const { promise, resolve } = Promise.withResolvers<void>();
		listGate = promise;
		renderUpdateNotes();

		expect(aboutButton()).not.toHaveTextContent("New");
		expect(screen.queryByRole("dialog")).toBeNull();

		resolve();
		await waitFor(() => expect(aboutButton()).toHaveTextContent("New"));
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
