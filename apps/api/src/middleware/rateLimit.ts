import { rateLimit } from "express-rate-limit";
import { env } from "../lib/env.js";

/**
 * Test runs, E2E and k6 load tests make many requests from one IP. Skipped under NODE_ENV=test
 * or with RATE_LIMIT_DISABLED=true (refused in production).
 */
const skip = () =>
  env.NODE_ENV === "test" || (env.RATE_LIMIT_DISABLED === "true" && env.NODE_ENV !== "production");

/** For cheap public lookups like the postcode checker. */
export const lookupLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip,
});

/** For auth and checkout. */
export const strictLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip,
});
