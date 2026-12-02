import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { ProductDto } from "@bloom/shared";
import { getAddons, getProduct } from "@/lib/catalog";
import { SITE_URL } from "@/lib/site";
import { productImageUrls } from "@/lib/assets";
import { AddToCart } from "@/components/shop/AddToCart";
import { PostcodeChecker } from "@/components/PostcodeChecker";

export async function generateMetadata({ params }: PageProps<"/shop/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug).catch(() => null);
  if (!product) return { title: "Bouquet not found", robots: { index: false } };
  const description = product.description.slice(0, 160);
  return {
    title: product.name,
    description,
    alternates: { canonical: `/shop/${product.slug}` },
    openGraph: {
      title: `${product.name} · Bloom Melbourne`,
      description,
      url: `/shop/${product.slug}`,
      images: productImageUrls(product.images),
    },
  };
}

function productJsonLd(product: ProductDto) {
  const url = `${SITE_URL}/shop/${product.slug}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    image: productImageUrls(product.images),
    url,
    brand: { "@type": "Brand", name: "Bloom Melbourne" },
    offers: product.sizes.map((s) => ({
      "@type": "Offer",
      name: s.name,
      price: (s.priceCents / 100).toFixed(2),
      priceCurrency: "AUD",
      availability: s.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url,
      areaServed: { "@type": "City", name: "Melbourne" },
    })),
  };
}

async function ProductDetails({ params }: Pick<PageProps<"/shop/[slug]">, "params">) {
  const { slug } = await params;
  const [product, addons] = await Promise.all([getProduct(slug), getAddons().catch(() => [])]);
  if (!product) notFound();

  return (
    <article className="grid gap-10 md:grid-cols-2">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd(product)).replace(/</g, "\\u003c") }}
      />
      {/* Placeholder until real photography is uploaded */}
      <div
        className="flex aspect-[4/5] items-center justify-center rounded-3xl bg-gradient-to-br from-rose-50 to-stone-100 text-8xl"
        role="img"
        aria-label={`${product.name} bouquet (photo coming soon)`}
      >
        <span aria-hidden>💐</span>
      </div>

      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-semibold text-stone-900 sm:text-4xl">{product.name}</h1>
          <p className="text-lg leading-relaxed text-stone-700">{product.description}</p>
          {(product.occasions.length > 0 || product.colours.length > 0) && (
            <ul className="flex flex-wrap gap-2" aria-label="Tags">
              {product.occasions.map((o) => (
                <li key={o}>
                  <Link
                    href={`/shop?occasion=${encodeURIComponent(o)}`}
                    className="inline-block rounded-full bg-rose-50 px-3 py-1 text-xs text-rose-800 hover:bg-rose-100"
                  >
                    {o}
                  </Link>
                </li>
              ))}
              {product.colours.map((c) => (
                <li key={c}>
                  <Link
                    href={`/shop?colour=${encodeURIComponent(c)}`}
                    className="inline-block rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-700 hover:bg-stone-200"
                  >
                    {c}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <AddToCart product={product} addons={addons} />

        <PostcodeChecker />

        <p className="text-xs text-stone-500">
          Flowers may be substituted with similar ones of equal or greater value.{" "}
          <Link href="/refunds" className="underline">
            Substitutions &amp; refunds
          </Link>
        </p>
      </div>
    </article>
  );
}

function ProductSkeleton() {
  return (
    <div className="grid gap-10 md:grid-cols-2" aria-busy aria-label="Loading bouquet">
      <div className="aspect-[4/5] animate-pulse rounded-3xl bg-stone-100" />
      <div className="flex flex-col gap-4">
        <div className="h-10 w-2/3 animate-pulse rounded-full bg-stone-100" />
        <div className="h-24 animate-pulse rounded-2xl bg-stone-100" />
        <div className="h-20 animate-pulse rounded-2xl bg-stone-100" />
      </div>
    </div>
  );
}

export default function ProductPage({ params }: PageProps<"/shop/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-stone-600">
        <Link href="/shop" className="hover:underline">
          ← All bouquets
        </Link>
      </nav>
      <Suspense fallback={<ProductSkeleton />}>
        <ProductDetails params={params} />
      </Suspense>
    </main>
  );
}
