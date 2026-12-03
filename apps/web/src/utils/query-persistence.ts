import type { Query } from "@tanstack/react-query";
import type { PersistedClient } from "@tanstack/react-query-persist-client";

let activeWipes = 0;

export function shouldPersistQuery(query: Query): boolean {
	return (
		activeWipes === 0 &&
		query.state.status === "success" &&
		query.meta?.persist !== false
	);
}

export async function withPersistenceSuspended(
	wipe: () => Promise<void>
): Promise<void> {
	activeWipes += 1;
	try {
		await wipe();
	} finally {
		activeWipes -= 1;
	}
}

function isInfiniteData(
	data: unknown
): data is { pageParams: unknown[]; pages: unknown[] } {
	return (
		typeof data === "object" &&
		data !== null &&
		"pageParams" in data &&
		"pages" in data &&
		Array.isArray(data.pageParams) &&
		Array.isArray(data.pages)
	);
}

export function deserializePersistedClient(cached: string): PersistedClient {
	const client: PersistedClient = JSON.parse(cached);
	for (const query of client.clientState.queries) {
		const { data } = query.state;
		if (isInfiniteData(data)) {
			data.pageParams = data.pageParams.map((param) => param ?? undefined);
		}
	}
	return client;
}
