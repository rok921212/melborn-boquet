import { z } from "zod";

/** Treat `FOO=` (empty) the same as unset. */
const optional = () =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  WEB_ORIGIN: z.string().url(),
  /** Public base URL of this API, used for locally stored uploads. */
  API_PUBLIC_URL: z.string().url().default("http://localhost:4000"),
  SESSION_SECRET: z.string().min(16, "SESSION_SECRET must be at least 16 characters"),
  BUSINESS_TIMEZONE: z.string().default("Australia/Melbourne"),
  /** Parent domain for the session cookie in production, e.g. ".bloom.com.au" */
  COOKIE_DOMAIN: optional(),

  // Payments — without STRIPE_SECRET_KEY the API runs in "dev payment mode" (non-production only).
  STRIPE_SECRET_KEY: optional(),
  STRIPE_WEBHOOK_SECRET: optional(),

  // Email — without RESEND_API_KEY emails are logged instead of sent.
  RESEND_API_KEY: optional(),
  EMAIL_FROM: z.string().default("Bloom <orders@bloom.com.au>"),
  SHOP_EMAIL: optional(),

  // File storage (S3 / Cloudflare R2). Without STORAGE_BUCKET files are saved to ./uploads.
  STORAGE_BUCKET: optional(),
  STORAGE_ACCESS_KEY: optional(),
  STORAGE_SECRET_KEY: optional(),
  STORAGE_ENDPOINT: optional(), // e.g. https://<account>.r2.cloudflarestorage.com
  STORAGE_REGION: z.string().default("auto"),
  STORAGE_PUBLIC_URL: optional(), // CDN base URL in front of the bucket

  SENTRY_DSN: optional(),

  // Neon Auth (Managed Better Auth). When set, POST /v1/auth/neon swaps a Neon Auth JWT for a bloom session.
  NEON_AUTH_BASE_URL: optional(),
  NEON_AUTH_JWKS_URL: optional(),

  // Maps (Phase 9). Without PLACES_API_KEY a built-in mock geocoder is used (non-production only).
  PLACES_API_KEY: optional(),
  GEOCODE_CACHE_TTL_DAYS: z.coerce.number().int().min(0).max(365).default(30),
  /** Exact drop-off pins are removed this many days after an order is finished (privacy). */
  PIN_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  /**
   * Catalogue cache invalidation on the web app (Next.js "use cache" tags). After admin catalogue/stock
   * edits and paid orders, the API POSTs the affected tags here. Both unset = no-op (pages then refresh
   * on their cacheLife schedule, a few minutes).
   */
  WEB_REVALIDATE_URL: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().url().optional()),
  REVALIDATE_SECRET: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().min(32, "REVALIDATE_SECRET must be at least 32 characters").optional(),
  ),
  /** Background jobs (reservation cleanup, low-stock email). Off in tests. */
  RUN_JOBS: z.enum(["true", "false"]).default("true"),
  /** Turns off rate limits for E2E / load tests. Ignored in production. */
  RATE_LIMIT_DISABLED: z.enum(["true", "false"]).default("false"),
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    console.error(`Invalid environment variables:\n${lines.join("\n")}\nSee apps/api/.env.example`);
    process.exit(1);
  }
  const e = parsed.data;
  if (e.NODE_ENV === "production") {
    const missing = (["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "RESEND_API_KEY"] as const).filter((k) => !e[k]);
    if (missing.length) {
      console.error(`Missing production environment variables: ${missing.join(", ")}`);
      process.exit(1);
    }
  }
  return e;
}

export const env = loadEnv();

export const stripeEnabled = () => Boolean(env.STRIPE_SECRET_KEY);
/** Dev payment mode: lets you complete orders locally without Stripe keys. Never in production. */
export const devPaymentsEnabled = () => !env.STRIPE_SECRET_KEY && env.NODE_ENV !== "production";
