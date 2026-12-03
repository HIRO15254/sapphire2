const OAUTH_AUTHORIZE_PARAMS = [
	"client_id",
	"response_type",
	"redirect_uri",
	"scope",
	"state",
	"code_challenge",
	"code_challenge_method",
	"nonce",
	"prompt",
	"login_hint",
	"display",
	"resource",
] as const;

const TRAILING_SLASH = /\/$/u;

export function resolveMcpAuthorizeRedirect(
	serverUrl: string,
	search: string
): string | null {
	const query = new URLSearchParams(search);
	if (!(query.has("client_id") && query.has("response_type"))) {
		return null;
	}
	const params = new URLSearchParams();
	for (const key of OAUTH_AUTHORIZE_PARAMS) {
		for (const value of query.getAll(key)) {
			params.append(key, value);
		}
	}
	const base = serverUrl.replace(TRAILING_SLASH, "");
	return `${base}/api/auth/oauth2/authorize?${params.toString()}`;
}
