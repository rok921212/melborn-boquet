import type { NextConfig } from "next";

// ---------------------------------------------------------------- Security headers / CSP (plan §9.9)
//
// Static CSP (no nonces): nonces force dynamic rendering, which would defeat cacheComponents / partial
// prerendering, so script-src keeps 'unsafe-inline' for Next's inline bootstrap scripts (Next docs:
// "Without Nonces"). Everything else is an explicit allow-list.
//
// CSP_MODE: "enforce" (default in production), "report" (Content-Security-Policy-Report-Only; default in
// development so a missed origin shows up as a console warning instead of breaking HMR/tools), "off".

const isDev = process.env.NODE_ENV === "development";

function origin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const apiOrigin = origin(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/v1");
const assetsOrigin = origin(process.env.NEXT_PUBLIC_ASSETS_URL);
const mapStyleOrigin = origin(process.env.NEXT_PUBLIC_MAP_STYLE_URL);
const sentryOrigin = origin(process.env.NEXT_PUBLIC_SENTRY_DSN);
const plausible = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN ? "https://plausible.io" : null;
/** Space-separated extra origins for connect-src/img-src (e.g. a CDN or the S3 endpoint), set at build time. */
const extra = (process.env.CSP_EXTRA_ORIGINS ?? "").split(/\s+/).filter(Boolean);

/** Map style, tiles, sprites and glyphs (MapTiler / Stadia) + OpenStreetMap raster tiles for the dev map. */
const MAP_HOSTS = [
  "https://api.maptiler.com",
  "https://*.maptiler.com",
  "https://tiles.stadiamaps.com",
  "https://*.stadiamaps.com",
  "https://tile.openstreetmap.org",
];

const list = (...items: (string | null | undefined | false)[]) => [...new Set(items.filter(Boolean) as string[])].join(" ");

const csp = {
  "default-src": "'self'",
  // 'wasm-unsafe-eval': WebAssembly decoders in the 3D builder (Draco / Basis KTX2) — not JS eval.
  "script-src": list("'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", isDev && "'unsafe-eval'", "https://js.stripe.com", plausible),
  "style-src": "'self' 'unsafe-inline'",
  "img-src": list("'self'", "data:", "blob:", apiOrigin, assetsOrigin, mapStyleOrigin, ...MAP_HOSTS, "https://*.stripe.com", ...extra),
  "font-src": "'self' data:",
  "connect-src": list(
    "'self'",
    isDev && "ws:",
    apiOrigin,
    assetsOrigin,
    mapStyleOrigin,
    ...MAP_HOSTS,
    "https://api.stripe.com",
    "https://*.r2.cloudflarestorage.com", // signed admin uploads (R2)
    plausible,
    sentryOrigin,
    ...extra,
  ),
  "media-src": list("'self'", "blob:", assetsOrigin),
  // MapLibre's worker (same-origin module, blob: fallback) and three.js / builder workers.
  "worker-src": "'self' blob:",
  "child-src": "'self' blob:",
  "frame-src": "https://js.stripe.com https://hooks.stripe.com",
  "object-src": "'none'",
  "base-uri": "'self'",
  "form-action": "'self'",
  "frame-ancestors": "'none'",
  // Only when the API is HTTPS: upgrading would break a local `next start` against http://localhost:4000.
  ...(apiOrigin?.startsWith("https:") ? { "upgrade-insecure-requests": "" } : {}),
};

const cspValue = Object.entries(csp)
  .map(([k, v]) => `${k} ${v}`.trim())
  .join("; ");

const cspMode = process.env.CSP_MODE ?? (isDev ? "report" : "enforce");

const securityHeaders = [
  ...(cspMode === "off"
    ? []
    : [{ key: cspMode === "report" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy", value: cspValue }]),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // The checkout map never asks for the device's location (the pin comes from the typed address).
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self \"https://js.stripe.com\")" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@bloom/shared"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
