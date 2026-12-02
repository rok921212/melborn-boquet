import * as Sentry from "@sentry/node";
import { env } from "./env.js";

let enabled = false;

/** Error reporting. Does nothing unless SENTRY_DSN is set. */
export function initSentry(): void {
  if (enabled || !env.SENTRY_DSN || env.NODE_ENV === "test") return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: 0,
  });
  enabled = true;
}

export function captureError(err: unknown, context?: Record<string, unknown>): void {
  if (!enabled) return;
  Sentry.captureException(err, context ? { extra: context } : undefined);
}
