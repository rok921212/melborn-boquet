import { expect, test, type Page } from "@playwright/test";

/** Reads "12 / 25 stems" from the builder summary. */
async function stemCount(page: Page): Promise<number> {
  const text = await page.getByText(/\d+\s*\/\s*\d+ stems/).first().innerText();
  const m = text.match(/(\d+)\s*\/\s*\d+ stems/);
  if (!m) throw new Error(`Couldn't read stem count from "${text}"`);
  return Number(m[1]);
}

test("builder: Surprise me, undo, redo, add to cart", async ({ page }) => {
  await page.goto("/builder");
  await expect(page.getByRole("heading", { level: 1, name: "Design your own bouquet" })).toBeVisible();

  const surprise = page.getByRole("button", { name: "Surprise me" });
  await expect(surprise).toBeEnabled({ timeout: 30_000 }); // catalogue + (lazy) 3D canvas
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });

  const before = await stemCount(page);
  await surprise.click();
  await expect.poll(() => stemCount(page)).toBeGreaterThan(0);
  const surprised = await stemCount(page);

  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(() => stemCount(page)).toBe(before);

  await expect(redo).toBeEnabled();
  await redo.click();
  await expect.poll(() => stemCount(page)).toBe(surprised);

  const addToCart = page.getByRole("button", { name: /^Add to cart/ });
  await expect(addToCart).toBeEnabled();
  await addToCart.click();
  await expect(page.getByText(/Added to your cart/)).toBeVisible({ timeout: 30_000 });
});
