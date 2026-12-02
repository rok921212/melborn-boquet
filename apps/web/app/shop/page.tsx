import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getProducts } from "@/lib/api";
import { getFlowerTypeNames } from "@/lib/catalog";
import { ProductCard } from "@/components/ProductCard";
import { ShopFilters } from "@/components/shop/ShopFilters";
import { ProductGridSkeleton } from "@/components/shop/ProductGridSkeleton";
import { parseShopFilters, productQuery } from "@/components/shop/filters";

export const metadata: Metadata = {
  title: "Shop bouquets",
  description: "Browse fresh bouquets for birthdays, anniversaries, sympathy and more — delivered across Melbourne.",
  alternates: { canonical: "/shop" },
};

const FALLBACK_OCCASIONS = ["Birthday", "Anniversary", "Sympathy", "Valentine's", "Mother's Day"];
const FALLBACK_FLOWERS = ["Rose", "Peony", "Tulip", "Lisianthus", "Gypsophila", "Eucalyptus"];

async function ShopResults({ searchParams }: Pick<PageProps<"/shop">, "searchParams">) {
  const filters = parseShopFilters(await searchParams);
  const query = productQuery(filters);
  const [products, all, flowerTypes] = await Promise.all([
    getProducts(query).catch(() => null),
    getProducts().catch(() => []),
    getFlowerTypeNames().catch(() => []),
  ]);

  const occasions = [...new Set([...FALLBACK_OCCASIONS, ...all.flatMap((p) => p.occasions)])].sort();
  const colours = [...new Set(all.flatMap((p) => p.colours))].sort();
  const active = Object.values(filters).some(Boolean);

  return (
    <>
      <ShopFilters
        key={JSON.stringify(filters)}
        values={filters}
        occasions={occasions}
        colours={colours}
        flowerTypes={flowerTypes.length ? flowerTypes : FALLBACK_FLOWERS}
      />
      {products === null ? (
        <p className="rounded-lg bg-amber-50 p-4 text-amber-900">
          We couldn&apos;t load our bouquets right now. Please refresh in a moment.
        </p>
      ) : products.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-2xl bg-white p-6">
          <p className="text-stone-700">No bouquets match those filters.</p>
          <div className="flex gap-4 text-sm">
            <Link href="/shop" className="font-medium underline">
              Clear filters
            </Link>
            <Link href="/builder" className="font-medium underline">
              Or design your own
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between text-sm text-stone-600">
            <p aria-live="polite">
              {products.length} {products.length === 1 ? "bouquet" : "bouquets"}
            </p>
            {active && (
              <Link href="/shop" className="underline">
                Clear filters
              </Link>
            )}
          </div>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default function ShopPage({ searchParams }: PageProps<"/shop">) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold text-stone-900">Shop bouquets</h1>
        <p className="text-stone-600">Hand-tied in Melbourne. Order by 1pm for same-day delivery.</p>
      </header>
      <Suspense
        fallback={
          <>
            <div className="h-20 animate-pulse rounded-2xl bg-stone-100" />
            <ProductGridSkeleton count={6} />
          </>
        }
      >
        <ShopResults searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
