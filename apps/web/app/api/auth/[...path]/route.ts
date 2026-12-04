import type { NextRequest } from "next/server";

/**
 * Neon Auth proxy. Neon Auth is optional: when NEON_AUTH_BASE_URL / NEON_AUTH_COOKIE_SECRET are not set this
 * route answers 404. The auth client is created lazily on the first request (not at import time) so
 * `next build` doesn't need the secrets.
 */
type Handler = (req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) => Promise<Response>;
type Handlers = Record<"GET" | "POST" | "PUT" | "DELETE" | "PATCH", Handler>;

let handlers: Promise<Handlers | null> | undefined;

function getHandlers() {
  handlers ??= (async () => {
    if (!process.env.NEON_AUTH_BASE_URL || !process.env.NEON_AUTH_COOKIE_SECRET) return null;
    const { auth } = await import("@/lib/auth/server");
    return auth.handler() as unknown as Handlers;
  })();
  return handlers;
}

function forward(method: keyof Handlers): Handler {
  return async (req, ctx) => {
    const h = await getHandlers();
    if (!h) return Response.json({ error: "Neon Auth is not configured" }, { status: 404 });
    return h[method](req, ctx);
  };
}

export const GET = forward("GET");
export const POST = forward("POST");
export const PUT = forward("PUT");
export const DELETE = forward("DELETE");
export const PATCH = forward("PATCH");
