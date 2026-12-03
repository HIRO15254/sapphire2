import { describe, expect, it } from "vitest";
import { resolveMcpAuthorizeRedirect } from "../oauth-redirect";

const SERVER = "http://localhost:8787";

const OAUTH_SEARCH = `?${new URLSearchParams({
	client_id: "client-1",
	code_challenge: "challenge",
	code_challenge_method: "S256",
	redirect_uri: "https://claude.ai/api/mcp/auth_callback",
	response_type: "code",
	scope: "openid profile",
	state: "abc123",
})}`;

describe("resolveMcpAuthorizeRedirect", () => {
	it("returns null when no OAuth authorize query is present", () => {
		expect(resolveMcpAuthorizeRedirect(SERVER, "")).toBeNull();
		expect(resolveMcpAuthorizeRedirect(SERVER, "?foo=bar")).toBeNull();
	});

	it("requires both client_id and response_type", () => {
		expect(resolveMcpAuthorizeRedirect(SERVER, "?client_id=c1")).toBeNull();
		expect(
			resolveMcpAuthorizeRedirect(SERVER, "?response_type=code")
		).toBeNull();
	});

	it("always targets the app server's authorize endpoint, never redirect_uri", () => {
		const url = resolveMcpAuthorizeRedirect(SERVER, OAUTH_SEARCH);
		expect(url).not.toBeNull();
		expect(
			url?.startsWith("http://localhost:8787/api/auth/oauth2/authorize?")
		).toBe(true);
		expect(url).not.toContain("claude.ai/api/mcp/auth_callback?");
	});

	it("forwards every allowlisted OAuth parameter", () => {
		const url = resolveMcpAuthorizeRedirect(SERVER, OAUTH_SEARCH);
		const params = new URL(url ?? "").searchParams;
		expect(params.get("client_id")).toBe("client-1");
		expect(params.get("response_type")).toBe("code");
		expect(params.get("redirect_uri")).toBe(
			"https://claude.ai/api/mcp/auth_callback"
		);
		expect(params.get("scope")).toBe("openid profile");
		expect(params.get("state")).toBe("abc123");
		expect(params.get("code_challenge")).toBe("challenge");
		expect(params.get("code_challenge_method")).toBe("S256");
	});

	it("forwards the provider's other authorize parameters, such as the DPoP binding and claims", () => {
		const extra = {
			acr_values: "0",
			claims: '{"id_token":{"email":{"essential":true}}}',
			display: "touch",
			dpop_jkt: "0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I",
			id_token_hint: "eyJhbGciOiJSUzI1NiJ9.e30.sig",
			login_hint: "user@example.com",
			ui_locales: "ja en",
		};
		const url = resolveMcpAuthorizeRedirect(
			SERVER,
			`${OAUTH_SEARCH}&${new URLSearchParams(extra)}`
		);
		const params = new URL(url ?? "").searchParams;
		for (const [key, value] of Object.entries(extra)) {
			expect(params.get(key)).toBe(value);
		}
	});

	it("drops login from prompt so the resumed authorize does not send the user back to sign in", () => {
		const only = new URL(
			resolveMcpAuthorizeRedirect(SERVER, `${OAUTH_SEARCH}&prompt=login`) ?? ""
		).searchParams;
		expect(only.has("prompt")).toBe(false);

		const combined = new URL(
			resolveMcpAuthorizeRedirect(
				SERVER,
				`${OAUTH_SEARCH}&prompt=login+consent`
			) ?? ""
		).searchParams;
		expect(combined.get("prompt")).toBe("consent");
	});

	it("drops unknown parameters instead of forwarding them", () => {
		const url = resolveMcpAuthorizeRedirect(
			SERVER,
			`${OAUTH_SEARCH}&evil=https%3A%2F%2Fevil.example&redirect=https%3A%2F%2Fevil.example`
		);
		const params = new URL(url ?? "").searchParams;
		expect(params.get("evil")).toBeNull();
		expect(params.get("redirect")).toBeNull();
	});

	it("keeps values the router would coerce and every repeated resource, but not max_age", () => {
		const url = resolveMcpAuthorizeRedirect(
			SERVER,
			"?client_id=42&response_type=code&state=1e5&nonce=null&max_age=0&resource=https%3A%2F%2Fa%2Fmcp&resource=https%3A%2F%2Fb%2Fmcp"
		);
		const params = new URL(url ?? "").searchParams;
		expect(params.get("client_id")).toBe("42");
		expect(params.get("state")).toBe("1e5");
		expect(params.get("nonce")).toBe("null");
		expect(params.getAll("resource")).toEqual([
			"https://a/mcp",
			"https://b/mcp",
		]);
		expect(params.has("max_age")).toBe(false);
	});

	it("normalizes a trailing slash on the server URL", () => {
		const url = resolveMcpAuthorizeRedirect(`${SERVER}/`, OAUTH_SEARCH);
		expect(
			url?.startsWith("http://localhost:8787/api/auth/oauth2/authorize?")
		).toBe(true);
	});

	it("URL-encodes parameter values", () => {
		const url = resolveMcpAuthorizeRedirect(
			SERVER,
			`?${new URLSearchParams({ client_id: "c 1&x=y", response_type: "code" })}`
		);
		expect(url).toContain("client_id=c+1%26x%3Dy");
	});
});
