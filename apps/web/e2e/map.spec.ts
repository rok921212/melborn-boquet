import { expect, test, type Page } from "@playwright/test";
import { API_URL, apiConfig, uniqueEmail } from "./helpers";

/**
 * Phase 9 checkout with the drop-off pin. Relies on the API's dev MOCK places provider (no PLACES_API_KEY),
 * which answers "12 Smith St Richmond" deterministically. Never depends on map tiles: the pin is moved with
 * the nudge buttons (which work even when WebGL/tiles aren't available); keyboard on the map pin is only
 * exercised when the map actually rendered.
 */

async function geoAvailable(page: Page): Promise<boolean> {
  const res = await page.request
    .get(`${API_URL}/delivery/autocomplete?q=${encodeURIComponent("12 Smith St Richmond")}&session=e2e-map-session`)
    .catch(() => null);
  if (!res || !res.ok()) return false;
  const body = (await res.json()) as { suggestions?: { placeId: string }[] };
  return (body.suggestions?.length ?? 0) > 0;
}

async function addProductAndOpenCheckout(page: Page) {
  await page.goto("/shop");
  const product = page.locator('main a[href^="/shop/"]').filter({ has: page.getByRole("heading") }).first();
  await product.click();
  await expect(page).toHaveURL(/\/shop\/[^/?#]+$/);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("Added to your cart.")).toBeVisible();
  await page.goto("/checkout");
  const form = page.getByRole("form", { name: "Checkout" });
  await expect(form).toBeVisible();
  return form;
}

async function pickAddress(page: Page, typed: string, option: RegExp) {
  const form = page.getByRole("form", { name: "Checkout" });
  const street = form.getByRole("combobox", { name: "Street address" });
  await street.click();
  await street.pressSequentially(typed, { delay: 15 });
  const opt = page.getByRole("listbox", { name: "Address suggestions" }).getByRole("option", { name: option }).first();
  await expect(opt).toBeVisible();
  // Keyboard selection (ArrowDown + Enter) exercises the combobox pattern.
  await street.press("ArrowDown");
  await expect(street).toHaveAttribute("aria-activedescendant", /.+/);
  await opt.click();
}

test("checkout with address autocomplete and an adjusted drop-off pin", async ({ page, request }) => {
  const config = await apiConfig(request);
  test.skip(!config?.devPayments, "API is not in dev payment mode");
  test.skip(!(await geoAvailable(page)), "Geo endpoints / mock places provider not available");

  const form = await addProductAndOpenCheckout(page);
  await form.getByLabel("Full name").fill("Map Buyer");
  await form.getByLabel("Email", { exact: true }).fill(uniqueEmail("map"));
  await form.getByLabel("Phone", { exact: true }).fill("0400 000 000");
  await form.getByLabel("Recipient name").fill("Pin Recipient");
  await form.getByLabel("Recipient phone").fill("0411 111 111");

  await pickAddress(page, "12 Smith St Richmond", /12 Smith St/);
  await expect(form.getByLabel("Suburb")).toHaveValue("Richmond");
  await expect(form.getByLabel("Postcode")).toHaveValue("3121");
  await expect(form.getByRole("combobox", { name: "Street address" })).toHaveValue("12 Smith St");

  const pin = page.getByTestId("delivery-pin");
  await expect(pin.getByText("Drag the pin to where the driver should drop off.")).toBeVisible();
  const summary = page.getByTestId("pin-summary");
  await expect(summary).toHaveText("Pin at 12 Smith St, Richmond");

  // Zone + fee from POST /delivery/check-point.
  await expect(page.getByTestId("pin-zone")).toContainText(/We deliver here: .+ · \$\d+\.\d{2} delivery/);

  // Move the pin ~10 m east with the nudge buttons (works without WebGL / tiles).
  await pin.getByRole("button", { name: /Move pin east/ }).click();
  await pin.getByRole("button", { name: /Move pin east/ }).click();
  await expect(summary).toHaveText(/Pin at 12 Smith St, Richmond, 1\d m from the address/);

  // Keyboard on the map pin, only when the map really rendered (headless GPUs may lack WebGL).
  const mapPin = page.getByTestId("drop-pin");
  if (await mapPin.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await mapPin.focus();
    await page.keyboard.press("Shift+ArrowUp");
    await expect(summary).toHaveText(/, 2\d m from the address/);
  }
  await expect(page.getByTestId("pin-zone")).toContainText("We deliver here");

  const dates = form.getByRole("radiogroup", { name: "Delivery date" });
  await expect(dates).toBeVisible();
  await dates.locator('[role="radio"]:not([disabled])').first().click();
  const times = form.getByRole("radiogroup", { name: "Delivery time" });
  await times.locator('[role="radio"]:not([disabled])').first().click();

  await page.getByRole("button", { name: /^Continue to payment/ }).click();
  await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
  await page.getByRole("button", { name: /Simulate payment/ }).click();

  await expect(page).toHaveURL(/\/order\/[^/?#]+/);
  await expect(page.getByRole("heading", { level: 1, name: /Thank you/ })).toBeVisible();
  await expect(page.getByText("Drop-off spot")).toBeVisible();
});

test("a pin outside every zone blocks checkout", async ({ page, request }) => {
  const config = await apiConfig(request);
  test.skip(!config, "API not reachable");
  test.skip(!(await geoAvailable(page)), "Geo endpoints / mock places provider not available");

  await addProductAndOpenCheckout(page);
  await pickAddress(page, "1 Station St Box Hill", /1 Station St/);
  await expect(page.getByTestId("pin-zone")).toContainText("Outside our delivery area");
  await expect(page.getByRole("button", { name: /^Continue to payment/ })).toBeDisabled();

  // The map is optional: dropping the pin re-enables the button (the postcode rules then apply).
  await page.getByRole("button", { name: "Don't use a pin" }).click();
  await expect(page.getByTestId("delivery-pin")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Continue to payment/ })).toBeEnabled();
});
