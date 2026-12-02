import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const API_URL = (process.env.E2E_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/v1").replace(/\/$/, "");

/** Unique per test run + project, so reruns never collide on email addresses. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** `{ devPayments, stripe }` from the API; null when the API is unreachable. */
export async function apiConfig(request: APIRequestContext): Promise<{ devPayments: boolean; stripe: boolean } | null> {
  const res = await request.get(`${API_URL}/config`).catch(() => null);
  if (!res || !res.ok()) return null;
  return res.json();
}

/** Signs in through the storefront login form. */
export async function signIn(page: Page, email: string, password: string, next?: string) {
  await page.goto(next ? `/account/login?next=${encodeURIComponent(next)}` : "/account/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/account\/login/);
}
