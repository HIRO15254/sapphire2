import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { runAuthRequest } from "@/shared/lib/auth-request";

type AuthSession = typeof authClient.$Infer.Session;

export type SessionState =
	| { session: AuthSession; status: "authenticated" }
	| { status: "signed-out" }
	| { status: "unavailable" };

export const SESSION_QUERY_KEY = ["auth", "session"] as const;

const AUTHENTICATED_STALE_TIME = 60_000;
const SESSION_TIMEOUT = 5000;

async function fetchSession(): Promise<SessionState> {
	const outcome = await runAuthRequest(
		authClient.getSession({
			fetchOptions: { signal: AbortSignal.timeout(SESSION_TIMEOUT) },
		})
	);
	if (outcome.kind !== "ok") {
		return { status: "unavailable" };
	}
	return outcome.data
		? { session: outcome.data, status: "authenticated" }
		: { status: "signed-out" };
}

export function sessionQueryOptions() {
	return queryOptions({
		meta: { persist: false },
		queryFn: fetchSession,
		queryKey: SESSION_QUERY_KEY,
		staleTime: (query) =>
			query.state.data?.status === "authenticated"
				? AUTHENTICATED_STALE_TIME
				: 0,
	});
}

export function resolveSession(
	queryClient: QueryClient
): Promise<SessionState> {
	return queryClient.fetchQuery(sessionQueryOptions());
}
