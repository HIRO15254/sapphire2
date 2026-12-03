import { QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { initTRPC, TRPCError } from "@trpc/server";
import { setupServer } from "msw/node";
import { toast } from "sonner";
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
import { trpcHttpHandler } from "@/__tests__/integration";
import { WithoutAnimations } from "@/__tests__/test-utils";
import { Toaster } from "@/shared/components/ui/sonner";
import { queryClient } from "@/utils/trpc";
import { LiveStartPage } from "../live-start-page";

vi.mock("@sapphire2/env/web", () => ({
	env: { VITE_SERVER_URL: "http://localhost:8787" },
}));

interface LiveItem {
	id: string;
	playSessions: { status: "active" | "ended" | "paused" }[];
}

interface ServerState {
	conflict: boolean;
	creates: unknown[];
	liveItems: LiveItem[];
}

const state: ServerState = { conflict: false, creates: [], liveItems: [] };
const COCKPIT = /^Cockpit/u;

const t = initTRPC.create();

const router = t.router({
	asset: t.router({
		list: t.procedure.input(z.unknown()).query(() => [
			{
				archivedAt: null,
				decimals: 0,
				id: "jpy",
				kind: "currency",
				name: "JPY",
			},
			{
				archivedAt: null,
				decimals: 2,
				id: "usd",
				kind: "currency",
				name: "USD",
			},
		]),
	}),
	live: t.router({
		create: t.procedure.input(z.unknown()).mutation(({ input }) => {
			if (state.conflict) {
				throw new TRPCError({
					code: "CONFLICT",
					message: "Another play session is already in progress",
				});
			}
			state.creates.push(input);
			return { id: "entry-1" };
		}),
		discard: t.procedure.input(z.unknown()).mutation(() => ({
			success: true as const,
		})),
		list: t.procedure
			.input(z.unknown())
			.query(() => ({ items: state.liveItems, nextCursor: null })),
	}),
	ringGame: t.router({
		listByRoom: t.procedure.input(z.unknown()).query(() => []),
	}),
	room: t.router({
		list: t.procedure
			.input(z.unknown())
			.query(() => [{ id: "room-1", name: "Riverside Club" }]),
	}),
	tournament: t.router({
		listByRoom: t.procedure.input(z.unknown()).query(() => []),
	}),
	userSetting: t.router({
		get: t.procedure.input(z.unknown()).query(() => ({ baseAssetId: "jpy" })),
	}),
});

const server = setupServer(trpcHttpHandler("http://localhost:8787", router));

function renderStartPage() {
	const rootRoute = createRootRoute({ component: Outlet });
	const startRoute = createRoute({
		component: LiveStartPage,
		getParentRoute: () => rootRoute,
		path: "/live/new",
	});
	const cockpitRoute = createRoute({
		component: () => <p>Cockpit {cockpitRoute.useParams().entryId}</p>,
		getParentRoute: () => rootRoute,
		path: "/live/$entryId",
	});
	const testRouter = createRouter({
		defaultPreload: false,
		history: createMemoryHistory({ initialEntries: ["/live/new"] }),
		routeTree: rootRoute.addChildren([startRoute, cockpitRoute]),
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<WithoutAnimations>
				<Toaster />
				<RouterProvider router={testRouter} />
			</WithoutAnimations>
		</QueryClientProvider>
	);
}

beforeAll(() => {
	Object.defineProperty(window, "matchMedia", {
		configurable: true,
		value: () => ({
			addEventListener: vi.fn(),
			matches: false,
			removeEventListener: vi.fn(),
		}),
	});
	server.listen({ onUnhandledFrame: "error" });
	queryClient.setDefaultOptions({
		mutations: { networkMode: "always", retry: false },
		queries: { networkMode: "always", retry: false, staleTime: 0 },
	});
});

beforeEach(() => {
	toast.dismiss();
	state.conflict = false;
	state.creates = [];
	state.liveItems = [];
	queryClient.clear();
});

afterEach(() => {
	server.resetHandlers();
});

afterAll(() => {
	server.close();
});

describe("LiveStartPage", () => {
	it("starts a cash game from the Start button below the form and opens its cockpit", async () => {
		const user = userEvent.setup();
		renderStartPage();

		await user.type(
			await screen.findByRole("textbox", { name: "Buy-in amount 1" }),
			"10,000"
		);
		await user.click(screen.getByRole("button", { name: "Start" }));

		expect(await screen.findByText("Cockpit entry-1")).toBeInTheDocument();
		expect(state.creates).toEqual([
			expect.objectContaining({
				kind: "cash",
				payments: [
					{ assetId: "jpy", effect: "real", quantity: 10_000, role: "buy_in" },
				],
			}),
		]);
		expect(await screen.findByText("Live session started")).toBeInTheDocument();
	});

	it("asks for a buy-in before starting a cash game", async () => {
		const user = userEvent.setup();
		renderStartPage();

		await user.click(await screen.findByRole("button", { name: "Start" }));

		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Enter an amount"
		);
		expect(state.creates).toEqual([]);
	});

	it("keeps the input on the form when another live session is already running", async () => {
		state.conflict = true;
		const user = userEvent.setup();
		renderStartPage();

		const amount = await screen.findByRole("textbox", {
			name: "Buy-in amount 1",
		});
		await user.type(amount, "10,000");
		await user.click(screen.getByRole("button", { name: "Start" }));

		expect(
			await screen.findByText("A live session is already running")
		).toBeInTheDocument();
		expect(amount).toHaveValue("10,000");
		expect(screen.queryByText(COCKPIT)).not.toBeInTheDocument();
	});

	it("opens the running session instead of a second start form", async () => {
		state.liveItems = [
			{ id: "entry-8", playSessions: [{ status: "ended" }] },
			{
				id: "entry-9",
				playSessions: [{ status: "ended" }, { status: "paused" }],
			},
		];
		renderStartPage();

		expect(await screen.findByText("Cockpit entry-9")).toBeInTheDocument();
	});
});
