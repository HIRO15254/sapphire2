import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import type { Query } from "@tanstack/react-query";
import {
	persistQueryClientRestore,
	persistQueryClientSave,
} from "@tanstack/react-query-persist-client";
import { describe, expect, it } from "vitest";
import { createTestQueryClient } from "@/__tests__/test-utils";
import {
	deserializePersistedClient,
	shouldPersistQuery,
} from "@/utils/query-persistence";

function queryWithStatus(status: "error" | "pending" | "success"): Query {
	return { state: { status } } as Query;
}

describe("shouldPersistQuery", () => {
	it("persists successful queries", () => {
		expect(shouldPersistQuery(queryWithStatus("success"))).toBe(true);
	});

	it("does not persist pending queries", () => {
		expect(shouldPersistQuery(queryWithStatus("pending"))).toBe(false);
	});

	it("does not persist failed queries", () => {
		expect(shouldPersistQuery(queryWithStatus("error"))).toBe(false);
	});
});

describe("deserializePersistedClient", () => {
	it("refetches a restored infinite query from the first page without a cursor", async () => {
		const storage = new Map<string, string>();
		const persister = createAsyncStoragePersister({
			deserialize: deserializePersistedClient,
			storage: {
				getItem: (key) => storage.get(key) ?? null,
				removeItem: (key) => {
					storage.delete(key);
				},
				setItem: (key, value) => {
					storage.set(key, value);
				},
			},
			throttleTime: 0,
		});
		const queryKey = ["history"];
		const pageParamsSent: unknown[] = [];
		const options = {
			getNextPageParam: (page: { nextCursor: string | null }) =>
				page.nextCursor ?? undefined,
			initialPageParam: undefined as string | undefined,
			queryFn: ({ pageParam }: { pageParam: string | undefined }) => {
				pageParamsSent.push(pageParam);
				return { nextCursor: pageParam === undefined ? "page-2" : null };
			},
			queryKey,
			staleTime: 0,
		};
		const saved = createTestQueryClient();
		saved.setQueryDefaults(queryKey, { gcTime: Number.POSITIVE_INFINITY });
		await saved.infiniteQuery({ ...options, pages: 2 });
		await persistQueryClientSave({ persister, queryClient: saved });

		const restored = createTestQueryClient();
		restored.setQueryDefaults(queryKey, { gcTime: Number.POSITIVE_INFINITY });
		await persistQueryClientRestore({ persister, queryClient: restored });
		pageParamsSent.length = 0;
		await restored.infiniteQuery(options);

		expect(pageParamsSent).toEqual([undefined, "page-2"]);
	});
});
