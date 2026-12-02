import { API_URL } from "@/lib/api";

const ASSETS_URL = process.env.NEXT_PUBLIC_ASSETS_URL || API_URL.replace(/\/v1\/?$/, "");

/** Resolve an image path from the API (e.g. "/uploads/x.png") to an absolute URL. */
export function assetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:|data:|blob:)/.test(url)) return url;
  return `${ASSETS_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

/**
 * Product photos that actually resolve: absolute URLs (R2/CDN) or API uploads. Seed data references
 * "/images/products/*.jpg" files that don't exist yet, so those are skipped (the UI shows a placeholder).
 */
export function productImageUrls(images: string[]): string[] {
  return images
    .filter((i) => /^https?:/.test(i) || i.startsWith("/uploads/"))
    .map((i) => assetUrl(i))
    .filter((i): i is string => !!i);
}
