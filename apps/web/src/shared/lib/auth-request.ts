export const AUTH_UNREACHABLE_MESSAGE =
	"Couldn't reach the server. Check your connection and try again.";

type AuthResponse<D, E> = { data: D; error: null } | { data: null; error: E };

export type AuthRequestOutcome<D, E> =
	| { data: D; kind: "ok" }
	| { error: NonNullable<E>; kind: "error" }
	| { cause: unknown; kind: "unreachable" };

export async function runAuthRequest<D, E>(
	request: Promise<AuthResponse<D, E>>
): Promise<AuthRequestOutcome<D, E>> {
	let response: AuthResponse<D, E>;
	try {
		response = await request;
	} catch (cause) {
		return { cause, kind: "unreachable" };
	}
	if (response.error) {
		return { error: response.error as NonNullable<E>, kind: "error" };
	}
	return { data: response.data as D, kind: "ok" };
}
