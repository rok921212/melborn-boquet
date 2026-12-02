export interface ShopFilterValues {
  occasion?: string;
  colour?: string;
  flowerType?: string;
  price?: string;
}

export const PRICE_RANGES = [
  { value: "under-100", label: "Under $100", minPrice: undefined, maxPrice: 9999 },
  { value: "100-150", label: "$100 – $150", minPrice: 10000, maxPrice: 15000 },
  { value: "150-plus", label: "$150 and over", minPrice: 15000, maxPrice: undefined },
] as const;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 40) || undefined;

export function parseShopFilters(sp: Record<string, string | string[] | undefined>): ShopFilterValues {
  const price = one(sp.price);
  return {
    occasion: one(sp.occasion),
    colour: one(sp.colour),
    flowerType: one(sp.flowerType),
    price: PRICE_RANGES.some((r) => r.value === price) ? price : undefined,
  };
}

/** Query for GET /products (prices in cents). */
export function productQuery(f: ShopFilterValues): Record<string, string> {
  const q: Record<string, string> = {};
  if (f.occasion) q.occasion = f.occasion;
  if (f.colour) q.colour = f.colour;
  if (f.flowerType) q.flowerType = f.flowerType;
  const range = PRICE_RANGES.find((r) => r.value === f.price);
  if (range?.minPrice !== undefined) q.minPrice = String(range.minPrice);
  if (range?.maxPrice !== undefined) q.maxPrice = String(range.maxPrice);
  return q;
}
