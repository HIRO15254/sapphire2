import { API_URL, expect, signIn, test } from "./fixtures";

test("directs desktop users to the supported mobile experience after login", async ({
	page,
	account,
	context,
}) => {
	await signIn(page, account);
	const cookie = (await context.cookies(API_URL)).find((entry) =>
		entry.name.endsWith("better-auth.session_token")
	);
	expect(cookie).toMatchObject({
		httpOnly: true,
		sameSite: "None",
		secure: true,
	});
	await expect(
		page.getByText("Use on your phone", { exact: true })
	).toBeVisible();
	await expect(
		page.getByText(
			"This app is optimized for mobile. Open it on a smartphone to continue."
		)
	).toBeVisible();
});

test("lets a desktop user sign out from the blocker", async ({
	page,
	account,
}) => {
	await signIn(page, account);
	await expect(page.getByText(`Signed in as ${account.email}`)).toBeVisible();

	await page.getByRole("button", { exact: true, name: "Sign out" }).click();

	await expect(page).toHaveURL((url) => url.pathname === "/login");
	await page.goto("/");
	await expect(page).toHaveURL((url) => url.pathname === "/login");
});
