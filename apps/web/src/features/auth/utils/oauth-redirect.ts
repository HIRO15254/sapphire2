const OAUTH_AUTHORIZE_PARAMS = [
	"response_type",
	"request",
	"request_uri",
	"redirect_uri",
	"scope",
	"state",
	"client_id",
	"prompt",
	"display",
	"ui_locales",
	"acr_values",
	"login_hint",
	"id_token_hint",
	"code_challenge",
	"code_challenge_method",
	"nonce",
	"claims",
	"dpop_jkt",
	"resource",
] as const;

const TRAILING_SLASH = /\/$/u;

function forwardedValue(key: string, value: string): string | null {
	if (key !== "prompt") {
		return value;
	}
	const prompt = value
		.split(" ")
		.filter((item) => item !== "login")
		.join(" ");
	return prompt || null;
}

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
			const forwarded = forwardedValue(key, value);
			if (forwarded !== null) {
				params.append(key, forwarded);
			}
		}
	}
	const base = serverUrl.replace(TRAILING_SLASH, "");
	return `${base}/api/auth/oauth2/authorize?${params.toString()}`;
}
