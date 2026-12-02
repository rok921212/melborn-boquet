import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test.describe("admin dashboard", () => {
  // The admin account comes from the seed (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD); a browser can't create one.
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run admin tests");

  test.beforeEach(async ({ page }) => {
    await signIn(page, ADMIN_EMAIL!, ADMIN_PASSWORD!, "/admin");
    await expect(page).toHaveURL(/\/admin/);
  });

  test("overview and every admin section load", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    await expect(page.getByText("Orders today")).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Admin" });
    const sections: [string, string][] = [
      ["Orders", "Orders"],
      ["Delivery run", "Delivery run"],
      ["Products", "Products"],
      ["Builder catalogue", "Builder catalogue"],
      ["Stock", "Stock"],
      ["Delivery", "Delivery"],
      ["Coupons", "Coupons"],
      ["Customers", "Customers"],
      ["Settings", "Settings"],
    ];
    for (const [link, heading] of sections) {
      await nav.getByRole("link", { name: link, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
      await expect(page.locator("main [role=alert]")).toHaveCount(0);
    }
  });

  test("template slot editor validates JSON", async ({ page }) => {
    await page.goto("/admin/catalogue");
    await page.getByRole("tab", { name: "Templates" }).click();
    await page.getByRole("button", { name: /^Edit template/ }).first().click();
    const slots = page.getByLabel(/Slots \(JSON\)/);
    await expect(page.getByText(/valid slots/)).toBeVisible();
    await slots.fill("[{");
    await expect(page.getByText(/invalid JSON/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
  });

  test("move a paid order into preparation", async ({ page }) => {
    await page.goto("/admin/orders?status=PAID");
    await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
    const table = page.getByRole("table", { name: "Orders" });
    await expect(table).toBeVisible();
    const first = table.getByRole("link", { name: /^#\d+/ }).first();
    if ((await first.count()) === 0) test.skip(true, "No paid orders to work with (run the checkout spec first)");
    await first.click();

    await expect(page.getByRole("heading", { level: 1, name: /^Order #\d+/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Print order sheet" })).toBeVisible();
    await page.getByRole("button", { name: "Start preparing" }).click();
    await expect(page.getByText("Status changed to Being prepared")).toBeVisible();

    await page.getByRole("link", { name: "Print order sheet" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^#\d+/ })).toBeVisible();
  });
});
