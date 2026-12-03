export const AUTH_MAX_BODY_BYTES = 16 * 1024;

const PROVIDER_PATH_PREFIX = "/api/auth/oauth2/";
const TRAILING_SLASHES = /\/+$/u;
const SERVED_PROVIDER_ENDPOINTS = new Set([
	"authorize",
	"consent",
	"continue",
	"introspect",
	"register",
	"revoke",
	"token",
	"userinfo",
]);

export function isUnservedProviderPath(path: string): boolean {
	return (
		path.startsWith(PROVIDER_PATH_PREFIX) &&
		!SERVED_PROVIDER_ENDPOINTS.has(
			path.slice(PROVIDER_PATH_PREFIX.length).replace(TRAILING_SLASHES, "")
		)
	);
}
