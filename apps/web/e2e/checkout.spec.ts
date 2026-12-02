import { expect, test } from "@playwright/test";
import { apiConfig, uniqueEmail } from "./helpers";

/**
 * Guest checkout end to end in dev payment mode (API without STRIPE_SECRET_KEY):
 * shop → product → add to cart → checkout → details + first available slot → simulate payment → Paid.
 */
test("guest can buy a bouquet and see it paid", async ({ page, request }) => {
  const config = await apiConfig(request);
  test.skip(!config?.devPayments, "API is not in dev payment mode (STRIPE_SECRET_KEY is set) — use a Stripe test card flow instead");

  await page.goto("/shop");
  await expect(page.getByRole("heading", { level: 1, name: "Shop bouquets" })).toBeVisible();
  const product = page.locator('main a[href^="/shop/"]').filter({ has: page.getByRole("heading") }).first();
  await product.click();
  await expect(page).toHaveURL(/\/shop\/[^/?#]+$/);

  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("Added to your cart.")).toBeVisible();

  await page.goto("/checkout");
  const form = page.getByRole("form", { name: "Checkout" });
  await expect(form).toBeVisible();

  await form.getByLabel("Full name").fill("Playwright Buyer");
  await form.getByLabel("Email", { exact: true }).fill(uniqueEmail("buyer"));
  await form.getByLabel("Phone", { exact: true }).fill("0400 000 000");
  await form.getByLabel("Recipient name").fill("Ada Recipient");
  await form.getByLabel("Recipient phone").fill("0411 111 111");
  await form.getByLabel("Street address").fill("1 Swanston Street");
  await form.getByLabel("Suburb").fill("Melbourne");
  await form.getByLabel("Postcode").fill("3000");

  // First available date, then its first available time slot.
  const dates = form.getByRole("radiogroup", { name: "Delivery date" });
  await expect(dates).toBeVisible();
  await dates.locator('[role="radio"]:not([disabled])').first().click();
  const times = form.getByRole("radiogroup", { name: "Delivery time" });
  await times.locator('[role="radio"]:not([disabled])').first().click();
  await expect(times.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);

  await form.getByLabel(/Message/).fill("Happy birthday from Playwright!");
  await page.getByRole("button", { name: /^Continue to payment/ }).click();

  await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
  await page.getByRole("button", { name: /Simulate payment/ }).click();

  await expect(page).toHaveURL(/\/order\/[^/?#]+/);
  await expect(page.getByRole("heading", { level: 1, name: /Thank you/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Order progress" }).locator('[aria-current="step"]')).toHaveText("Paid");
});
