import type { RequestHandler } from "express";

/**
 * Default cache policy for every /v1 response: never stored by a browser, CDN or proxy.
 *
 * Many /v1 responses carry customer data (profile, addresses, orders, guest order tracking,
 * admin screens). Without an explicit header a CDN rule such as "cache everything" could store
 * them and serve one customer's data to another. Routes whose response is genuinely public may
 * override this with `res.set("Cache-Control", "public, …")` (see /delivery/zones.geojson).
 *
 * The public catalogue is cached on the Next.js server instead (lib/catalog.ts, "use cache"),
 * where it is invalidated on admin edits (lib/revalidate.ts → POST /api/revalidate on the web app).
 */
export const noStoreByDefault: RequestHandler = (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  // Responses depend on the session cookie: any cache that ignores no-store must still key on it.
  res.vary("Cookie");
  next();
};
