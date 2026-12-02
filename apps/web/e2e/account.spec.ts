import { expect, test } from "@playwright/test";
import { signIn, uniqueEmail } from "./helpers";

test("account: register, sign out, sign back in", async ({ page }) => {
  const email = uniqueEmail("e2e-account");
  const password = "correct-horse-battery-staple";

  await page.goto("/account/register");
  await page.getByLabel(/^Name/).fill("Robin Tester");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/account(\?|$)/);
  await expect(page.getByRole("heading", { level: 1, name: /Hi, Robin/ })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);

  // Logged out: the account page sends us to the login form.
  await page.goto("/account");
  await expect(page).toHaveURL(/\/account\/login/);

  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/account(\?|$)/);
  await expect(page.getByRole("heading", { level: 1, name: /Hi, Robin/ })).toBeVisible();
});
