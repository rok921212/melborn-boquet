import { createNeonAuth } from "@neon/auth/next/server";

/**
 * Neon Auth (Managed Better Auth) on the Next.js server. Browser auth calls go to the same-origin proxy in
 * app/api/auth/[...path]/route.ts, which forwards them to the branch's NEON_AUTH_BASE_URL.
 *
 * Bloom's own API session (bloom_session cookie) is still what the Express API trusts: after a Neon Auth
 * sign-in the browser swaps its Neon JWT for that session via POST /v1/auth/neon.
 */
export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! },
});
