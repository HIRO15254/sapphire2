import type { AppRouter } from "@sapphire2/api/routers/index";

import { env } from "@sapphire2/env/web";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { del, get, set } from "idb-keyval";
import { createElement } from "react";
import { toast } from "sonner";
import { Toast } from "@/shared/components/ui/sonner";
import { isConcurrentChange, trpcErrorCode } from "@/shared/lib/query-failure";
import { SESSION_QUERY_KEY } from "@/shared/lib/session";
import {
	deserializePersistedClient,
	withPersistenceSuspended,
} from "@/utils/query-persistence";

function expireSessionOnUnauthorized(error: unknown): void {
	if (trpcErrorCode(error) === "UNAUTHORIZED") {
		queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
	}
}

export const queryClient = new QueryClient({
	defaultOptions: {
		mutations: {
			networkMode: "offlineFirst",
		},
		queries: {
			gcTime: 1000 * 60 * 60 * 24,
			networkMode: "offlineFirst",
			staleTime: 0,
		},
	},
	mutationCache: new MutationCache({ onError: expireSessionOnUnauthorized }),
	queryCache: new QueryCache({ onError: expireSessionOnUnauthorized }),
});

queryClient.getMutationCache().subscribe((event) => {
	if (event.type !== "updated" || event.action.type !== "error") {
		return;
	}
	const { error } = event.action;
	if (!isConcurrentChange(error)) {
		return;
	}
	toast.custom(
		() =>
			createElement(Toast, { title: error.message, variant: "destructive" }),
		{
			classNames: {
				content: "!w-full",
				toast: "!border-0 !bg-transparent !p-0 !shadow-[none]",
			},
			duration: 6000,
			unstyled: true,
		}
	);
	queryClient.invalidateQueries();
});

export const persister = createAsyncStoragePersister({
	deserialize: deserializePersistedClient,
	key: "sapphire2-query-cache",
	storage: {
		getItem: (key) => get(key),
		removeItem: (key) => del(key),
		setItem: (key, value) => set(key, value),
	},
});

export function clearPersistedQueryCache(): Promise<void> {
	return withPersistenceSuspended(async () => {
		queryClient.clear();
		await persister.removeClient();
	});
}

export const trpcClient = createTRPCClient<AppRouter>({
	links: [
		httpBatchLink({
			fetch: (url, options) =>
				fetch(url, {
					...options,
					credentials: "include",
				}),
			url: `${env.VITE_SERVER_URL}/trpc`,
		}),
	],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({
	client: trpcClient,
	queryClient,
});
