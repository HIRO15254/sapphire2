import { account, session } from "@sapphire2/db/schema/auth";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { test } from "./test-fixture";
import {
	type CookieJar,
	createWorkerClient,
	jsonPost,
	signUp,
	WEB_ORIGIN,
	type WorkerClient,
} from "./worker-http";

const HOUR_MS = 60 * 60 * 1000;

interface GatedOperation {
	name: string;
	removesAccount: boolean;
	send: (
		request: WorkerClient,
		jar: CookieJar,
		accountId: string
	) => Promise<Response>;
}

const GATED_OPERATIONS: GatedOperation[] = [
	{
		name: "unlinking a sign-in method",
		removesAccount: true,
		send: (request, jar, accountId) =>
			request("/api/auth/unlink-account", {
				...jsonPost({ accountId }),
				jar,
			}),
	},
	{
		name: "starting a passkey registration",
		removesAccount: false,
		send: (request, jar) =>
			request("/api/auth/passkey/generate-register-options", {
				headers: { origin: WEB_ORIGIN },
				jar,
				method: "GET",
			}),
	},
];

const CASES = GATED_OPERATIONS.flatMap((operation) => [
	{ ...operation, fresh: true, signedInHoursAgo: 23 },
	{ ...operation, fresh: false, signedInHoursAgo: 25 },
]);

describe("session freshness", () => {
	test.for(CASES)(
		"$name with a session signed in $signedInHoursAgo hours ago (fresh: $fresh)",
		async ({ fresh, removesAccount, send, signedInHoursAgo }, { api }) => {
			const request = createWorkerClient(api.d1);
			const jar = await signUp(request, "member@example.test");
			const [member] = await api.db
				.select({ userId: account.userId })
				.from(account);
			const googleAccountId = "google-account";
			await api.db.insert(account).values({
				accountId: "google-sub",
				id: googleAccountId,
				providerId: "google",
				updatedAt: new Date(),
				userId: member?.userId ?? "",
			});
			await api.db.update(session).set({
				createdAt: new Date(Date.now() - signedInHoursAgo * HOUR_MS),
			});

			const response = await send(request, jar, googleAccountId);
			if (fresh) {
				expect(response.status).toBe(200);
			} else {
				expect(response.status).toBe(403);
				expect(await response.json()).toMatchObject({
					code: "SESSION_NOT_FRESH",
				});
			}
			expect(
				await api.db
					.select({ id: account.id })
					.from(account)
					.where(eq(account.id, googleAccountId))
			).toEqual(fresh && removesAccount ? [] : [{ id: googleAccountId }]);
			const current = await request("/api/auth/get-session", {
				jar,
				method: "GET",
			});
			expect(await current.json()).toMatchObject({
				user: { email: "member@example.test" },
			});
		}
	);
});
