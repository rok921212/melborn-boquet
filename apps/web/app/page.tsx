import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getProducts } from "@/lib/api";
import { ProductCard } from "@/components/ProductCard";
import { PostcodeChecker } from "@/components/PostcodeChecker";
import { ButtonLink } from "@/components/ui";
import { ProductGridSkeleton } from "@/components/shop/ProductGridSkeleton";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

const OCCASIONS = ["Birthday", "Anniversary", "Sympathy", "Valentine's", "Mother's Day"];

async function BestSellers() {
  // Fresh per request (stock/featured can change); also keeps the API out of the build.
  await connection();
  let products = await getProducts({ featured: "true" }).catch(() => null);
  if (products && products.length === 0) products = await getProducts().catch(() => null);
  if (products === null) {
    return (
      <p className="rounded-lg bg-amber-50 p-4 text-amber-900">
        We couldn&apos;t load our bouquets right now. Please refresh in a moment.
      </p>
    );
  }
  if (products.length === 0) return <p className="text-stone-600">No bouquets yet. Check back soon.</p>;
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {products.slice(0, 6).map((p) => (
        <ProductCard key={p.id} product={p} />
      ))}
    </div>
  );
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-10 sm:px-6">
      <section className="flex flex-col items-start gap-6 rounded-3xl bg-rose-50 px-6 py-14 sm:px-12">
        <p className="text-sm font-medium uppercase tracking-widest text-rose-700">Melbourne florist</p>
        <h1 className="max-w-2xl text-4xl font-semibold leading-tight text-stone-900 sm:text-5xl">
          Fresh bouquets, delivered across Melbourne — or design your own.
        </h1>
        <p className="max-w-xl text-lg text-stone-700">
          Choose a ready-made arrangement, or build a one-of-a-kind bouquet stem by stem in 3D.
        </p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/shop" size="lg">
            Shop bouquets
          </ButtonLink>
          <ButtonLink href="/builder" size="lg" variant="secondary">
            Design your own
          </ButtonLink>
        </div>
      </section>

      <section className="flex flex-col gap-6">
        <div className="flex items-end justify-between gap-4">
          <h2 className="text-2xl font-semibold text-stone-900">Best sellers</h2>
          <Link href="/shop" className="text-sm font-medium text-stone-700 hover:underline">
            See all bouquets →
          </Link>
        </div>
        <Suspense fallback={<ProductGridSkeleton />}>
          <BestSellers />
        </Suspense>
      </section>

      <section className="grid gap-8 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <h2 className="text-2xl font-semibold text-stone-900">Shop by occasion</h2>
          <ul className="flex flex-wrap gap-3">
            {OCCASIONS.map((o) => (
              <li key={o}>
                <Link
                  href={`/shop?occasion=${encodeURIComponent(o)}`}
                  className="inline-block rounded-full bg-stone-100 px-5 py-2 text-stone-800 hover:bg-stone-200"
                >
                  {o}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-4">
          <h2 className="text-2xl font-semibold text-stone-900">Delivery across Melbourne</h2>
          <PostcodeChecker />
          <p className="text-sm text-stone-600">
            Order by 1pm for same-day delivery. <Link href="/delivery" className="underline">Delivery details</Link>
          </p>
        </div>
      </section>

      <section className="flex flex-col items-start gap-4 rounded-3xl bg-stone-900 px-6 py-12 text-white sm:px-12">
        <h2 className="text-3xl font-semibold">Design your own bouquet</h2>
        <p className="max-w-xl text-stone-300">
          Pick a shape, drag in roses, peonies and tulips, choose your wrap and ribbon — and see the price as you go.
        </p>
        <Link href="/builder" className="rounded-full bg-white px-6 py-3 font-medium text-stone-900 hover:bg-rose-50">
          Start designing
        </Link>
      </section>
    </main>
  );
}
