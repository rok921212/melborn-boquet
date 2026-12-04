import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";

/**
 * Called by the Express API (apps/api/src/lib/revalidate.ts) after admin catalogue/stock edits and paid
 * orders, so cached public catalogue data (lib/catalog.ts) is refreshed on the next request instead of
 * after its cacheLife. Server-to-server only: requires `Authorization: Bearer <REVALIDATE_SECRET>`.
 */

/** Must match the tags assigned with cacheTag() in lib/catalog.ts. */
const ALLOWED_TAGS = new Set(["products", "addons", "flower-types"]);

const NO_STORE = { "Cache-Control": "private, no-store" };

function authorised(header: string | null): boolean {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || secret.length < 32 || !header?.startsWith("Bearer ")) return false;
  // Hash both sides so the comparison is constant-time regardless of length.
  const a = createHash("sha256").update(header.slice("Bearer ".length)).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorised(request.headers.get("authorization"))) {
    return Response.json({ error: "Unauthorised" }, { status: 401, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { tags?: unknown } | null;
  const tags = Array.isArray(body?.tags) ? body.tags.filter((t): t is string => typeof t === "string") : [];
  const valid = [...new Set(tags)].filter((t) => ALLOWED_TAGS.has(t));
  if (valid.length === 0) {
    return Response.json({ error: "No valid tags" }, { status: 400, headers: NO_STORE });
  }

  // expire: 0 → the next request refetches (no stale prices or stock are served after an edit).
  for (const tag of valid) revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: valid }, { headers: NO_STORE });
}
