import Link from "next/link";
import { formatAud, type ProductDto } from "@bloom/shared";

export function ProductCard({ product }: { product: ProductDto }) {
  return (
    <Link
      href={`/shop/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white transition hover:shadow-md"
    >
      {/* Placeholder until real photography is uploaded */}
      <div className="flex aspect-[4/5] items-center justify-center bg-gradient-to-br from-rose-50 to-stone-100 text-5xl">
        <span aria-hidden>💐</span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <h3 className="font-medium text-stone-900 group-hover:underline">{product.name}</h3>
        <p className="line-clamp-2 text-sm text-stone-600">{product.description}</p>
        <p className="mt-auto pt-2 text-sm font-semibold text-stone-900">
          From {formatAud(product.fromPriceCents)}
        </p>
      </div>
    </Link>
  );
}
