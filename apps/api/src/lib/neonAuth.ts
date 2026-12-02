import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { env } from "./env.js";
import { HttpError } from "./errors.js";

/** Claims Neon Auth (Managed Better Auth, JWT plugin) puts in its EdDSA access tokens. */
export interface NeonAuthClaims extends JWTPayload {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string | null;
}

export const neonAuthEnabled = () => Boolean(env.NEON_AUTH_JWKS_URL && env.NEON_AUTH_BASE_URL);

// jose caches the key set and refetches it on an unknown `kid` (key rotation).
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Verifies a Neon Auth JWT (signature, expiry, issuer) and returns its claims. */
export async function verifyNeonAuthToken(token: string): Promise<NeonAuthClaims> {
  if (!neonAuthEnabled()) throw new HttpError(404, "NOT_FOUND", "Neon Auth is not configured");
  jwks ??= createRemoteJWKSet(new URL(env.NEON_AUTH_JWKS_URL!));

  let payload: JWTPayload;
  try {
    // Neon Auth sets both iss and aud to the Auth host's origin (checked against a real token, 2026-12-02).
    const origin = new URL(env.NEON_AUTH_BASE_URL!).origin;
    ({ payload } = await jwtVerify(token, jwks, { issuer: origin, audience: origin, algorithms: ["EdDSA"] }));
  } catch {
    throw new HttpError(401, "INVALID_TOKEN", "Sign-in token is invalid or expired");
  }

  if (typeof payload.sub !== "string" || typeof payload.email !== "string") {
    throw new HttpError(401, "INVALID_TOKEN", "Sign-in token is missing user claims");
  }
  return payload as NeonAuthClaims;
}
