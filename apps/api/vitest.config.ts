import "dotenv/config";
import { defineConfig } from "vitest/config";

/** Test-only Stripe webhook secret: tests sign their own events with it. */
const TEST_WEBHOOK_SECRET = "whsec_test_bloom_commerce_suite";

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      // Dev payment mode + logged emails, regardless of what's in .env.
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      RESEND_API_KEY: "",
      STORAGE_BUCKET: "",
      SENTRY_DSN: "",
      RUN_JOBS: "false",
    },
    fileParallelism: false,
  },
});
