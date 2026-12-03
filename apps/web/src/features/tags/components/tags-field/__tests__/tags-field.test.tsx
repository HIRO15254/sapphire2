import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { initTRPC, TRPCError } from "@trpc/server";
import { setupServer } from "msw/node";
import { useState } from "react";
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
import {
	renderIntegrationPage,
	trpcHttpHandler,
} from "@/__tests__/integration";
import { Toaster } from "@/shared/components/ui/sonner";
import { queryClient } from "@/utils/trpc";
import { TagsField } from "../tags-field";

vi.mock("@sapphire2/env/web", () => ({
	env: { VITE_SERVER_URL: "http://localhost:8787" },
}));

const TAGS_BUTTON = /^Tags:/u;
const CREATE_ROW = /^Create/u;
const TILT_ROW = /^Tilt/u;

interface TagState {
	id: string;
	name: string;
	usageCount: number;
}

const state = {
	creates: [] as string[],
	nextId: 0,
	tags: [] as TagState[],
};

const t = initTRPC.create();

const router = t.router({
	entry: t.router({}),
	entryTag: t.router({
		create: t.procedure
			.input(z.object({ name: z.string() }))
			.mutation(({ input }) => {
				state.creates.push(input.name);
				if (state.tags.some((row) => row.name === input.name)) {
					throw new TRPCError({ code: "CONFLICT" });
				}
				state.nextId += 1;
				const tag = { id: `new-${state.nextId}`, name: input.name };
				state.tags.push({ ...tag, usageCount: 0 });
				return tag;
			}),
		delete: t.procedure
			.input(z.object({ id: z.string() }))
			.mutation(({ input }) => {
				state.tags = state.tags.filter((tag) => tag.id !== input.id);
				return { id: input.id };
			}),
		list: t.procedure.input(z.unknown()).query(() => state.tags),
	}),
});

const server = setupServer(trpcHttpHandler("http://localhost:8787", router));

function Harness({ initial }: { initial: string[] }) {
	const [value, setValue] = useState(initial);
	return <TagsField kind="entry" onChange={setValue} value={value} />;
}

function renderField(initial: string[] = []) {
	return renderIntegrationPage(
		<>
			<Toaster />
			<Harness initial={initial} />
		</>,
		{ path: "/", queryClient }
	);
}

async function openPicker(user: UserEvent) {
	await user.click(await screen.findByRole("button", { name: TAGS_BUTTON }));
	return within(await screen.findByRole("dialog", { name: "Tags" }));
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
	queryClient.clear();
	state.creates = [];
	state.nextId = 0;
	state.tags = [
		{ id: "deep", name: "Deep run", usageCount: 8 },
		{ id: "tilt", name: "Tilt", usageCount: 12 },
	];
});

afterEach(() => {
	server.resetHandlers();
});

afterAll(() => {
	server.close();
});

describe("TagsField", () => {
	it("filters without case, creates a missing tag and applies the picks only on Done", async () => {
		const user = userEvent.setup();
		renderField();
		const picker = await openPicker(user);
		const search = picker.getByRole("searchbox", { name: "Search tags" });

		await user.type(search, "DEEP RUN");
		expect(
			await picker.findByRole("checkbox", { name: "Deep run" })
		).toBeInTheDocument();
		expect(picker.queryByRole("checkbox", { name: "Tilt" })).toBeNull();
		expect(picker.queryByRole("button", { name: CREATE_ROW })).toBeNull();

		await user.clear(search);
		await user.type(search, "Bubble");
		expect(picker.getByText("No matching tags")).toBeInTheDocument();
		await user.click(picker.getByRole("button", { name: "Create “Bubble”" }));

		expect(
			await picker.findByRole("checkbox", { checked: true, name: "Bubble" })
		).toBeInTheDocument();
		expect(state.creates).toEqual(["Bubble"]);
		await user.click(picker.getByRole("checkbox", { name: "Tilt" }));
		await user.click(picker.getByRole("button", { name: "Done" }));

		expect(
			await screen.findByRole("button", { name: "Tags: Tilt, Bubble" })
		).toBeInTheDocument();

		const reopened = await openPicker(user);
		await user.click(reopened.getByRole("checkbox", { name: "Tilt" }));
		await user.click(reopened.getByRole("button", { name: "Cancel" }));

		await waitFor(() =>
			expect(screen.queryByRole("dialog", { name: "Tags" })).toBeNull()
		);
		expect(
			screen.getByRole("button", { name: "Tags: Tilt, Bubble" })
		).toBeInTheDocument();
	});

	it("keeps New tag open when the name is taken in another case", async () => {
		const user = userEvent.setup();
		renderField();
		const picker = await openPicker(user);
		await picker.findByRole("checkbox", { name: "Tilt" });

		await user.click(picker.getByRole("button", { name: "New tag" }));
		const sheet = within(
			await screen.findByRole("dialog", { name: "New tag" })
		);
		await user.type(sheet.getByLabelText("Name *"), " tilt ");
		await user.click(sheet.getByRole("button", { name: "Create" }));

		expect(
			await sheet.findByText("A tag with this name already exists")
		).toBeInTheDocument();
		expect(state.creates).toEqual([]);
	});

	it("drops a tag deleted in Manage tags from the field", async () => {
		const user = userEvent.setup();
		renderField(["tilt"]);
		const picker = await openPicker(user);
		await user.click(
			await picker.findByRole("button", { name: "Manage tags" })
		);
		const manage = within(
			await screen.findByRole("dialog", { name: "Manage tags" })
		);
		await user.click(manage.getByRole("button", { name: TILT_ROW }));
		await user.click(await screen.findByRole("button", { name: "Delete" }));

		const confirm = within(
			await screen.findByRole("dialog", { name: "Delete Tilt?" })
		);
		expect(
			confirm.getByText("It is removed from 12 sessions. This can’t be undone.")
		).toBeInTheDocument();
		await user.click(confirm.getByRole("button", { name: "Delete" }));

		expect(
			await screen.findByRole("button", { hidden: true, name: "Tags: None" })
		).toBeInTheDocument();
		expect(state.tags.map((tag) => tag.id)).toEqual(["deep"]);
	});
});
