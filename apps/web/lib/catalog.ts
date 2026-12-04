import { cacheLife, cacheTag } from "next/cache";
import type { ProductDto } from "@bloom/shared";
import { ApiError, apiFetch } from "@/lib/api";

export interface AddonDto {
  id: string;
  name: string;
  image: string | null;
  priceCents: number;
  inStock: boolean;
}

/**
 * Server-side catalogue reads, cached for a few minutes (products change rarely).
 * Public data only: every fetch uses credentials "omit", so no session can leak into a shared cache entry.
 * Tags are expired by the API after admin edits / paid orders (app/api/revalidate/route.ts).
 * Returns null for an unknown slug; throws if the API is down (so error.tsx shows, and nothing bad is cached).
 */
export async function getProduct(slug: string): Promise<ProductDto | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag("products", `product:${slug}`);
  try {
    const { product } = await apiFetch<{ product: ProductDto }>(`/products/${encodeURIComponent(slug)}`, {
      credentials: "omit",
    });
    return product;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function getAddons(): Promise<AddonDto[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("addons");
  const { addons } = await apiFetch<{ addons: AddonDto[] }>("/addons", { credentials: "omit" });
  return addons;
}

/** Distinct flower type names for the shop filter (from the builder catalogue). Throws if the API is down. */
export async function getFlowerTypeNames(): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("flower-types");
  const { flowers } = await apiFetch<{ flowers: { flowerTypeName: string }[] }>("/builder/catalogue", {
    credentials: "omit",
  });
  return [...new Set(flowers.map((f) => f.flowerTypeName))].sort();
}
