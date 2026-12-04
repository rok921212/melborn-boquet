import { env } from "./env.js";
import { logger } from "./logger.js";

/**
 * Cache tags used by the web app's server-side catalogue cache (apps/web/lib/catalog.ts).
 * Keep in sync with the allow-list in apps/web/app/api/revalidate/route.ts.
 */
export type CacheTag = "products" | "addons" | "flower-types";

/**
 * Asks the web app to expire cached catalogue data for these tags. Fire-and-forget: never throws and
 * never delays the API response. PostgreSQL stays the source of truth (checkout re-prices everything),
 * so a failed call only means a public page shows old content until its cacheLife runs out.
 */
export function revalidateWebCache(tags: CacheTag[]): Promise<void> {
  const url = env.WEB_REVALIDATE_URL;
  const secret = env.REVALIDATE_SECRET;
  if (!url || !secret || tags.length === 0) return Promise.resolve();

  return fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ tags: [...new Set(tags)] }),
    signal: AbortSignal.timeout(5000),
  })
    .then((res) => {
      if (!res.ok) logger.warn({ status: res.status, tags }, "Web cache revalidation was rejected");
    })
    .catch((err: unknown) => {
      logger.warn({ err: (err as Error).message, tags }, "Web cache revalidation failed");
    });
}

/** Admin resources (first path segment under /v1/admin) → web cache tags they affect. */
const ADMIN_TAGS: Record<string, CacheTag[]> = {
  products: ["products"],
  addons: ["addons"],
  stock: ["products", "addons"],
  "flower-types": ["flower-types"],
  flowers: ["flower-types"],
};

export function tagsForAdminPath(path: string): CacheTag[] {
  const segment = path.replace(/^\/+/, "").split("/")[0] ?? "";
  return ADMIN_TAGS[segment] ?? [];
}
