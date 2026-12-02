import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests run against the real API in dev payment mode (no STRIPE_SECRET_KEY), so checkout
 * completes with the "simulate payment" button. Needs a migrated + seeded database.
 *
 *   pnpm --filter @bloom/web e2e            # starts API + web if they aren't running
 *   E2E_BASE_URL=https://staging.example pnpm --filter @bloom/web e2e   # against a deployment
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const external = Boolean(process.env.E2E_BASE_URL);
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // tests share one DB and delivery-slot capacity
  workers: isCI ? 1 : 2,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "en-AU",
    timezoneId: "Australia/Melbourne",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // Mobile layout in Chromium (Pixel) so only one browser has to be installed.
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: external
    ? undefined
    : [
        {
          command: "pnpm --filter @bloom/api dev",
          url: "http://localhost:4000/health",
          reuseExistingServer: true,
          timeout: 120_000,
          stdout: "pipe",
          // NODE_ENV=test in CI skips the per-IP rate limits (dev payment mode still applies without a Stripe key).
          env: { RUN_JOBS: "false", ...(isCI ? { NODE_ENV: "test" } : {}) },
        },
        {
          command: isCI ? "pnpm --filter @bloom/web start" : "pnpm --filter @bloom/web dev",
          url: "http://localhost:3000",
          reuseExistingServer: true,
          timeout: 180_000,
          stdout: "pipe",
        },
      ],
});
