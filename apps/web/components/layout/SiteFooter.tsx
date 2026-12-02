import Link from "next/link";

const ABN = process.env.NEXT_PUBLIC_ABN || "00 000 000 000";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-stone-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm text-stone-600 sm:grid-cols-3 sm:px-6">
        <div className="flex flex-col gap-2">
          <p className="text-lg font-semibold text-stone-900">
            bloom<span className="text-rose-600">.</span>
          </p>
          <p>Fresh bouquets, hand-made in Melbourne and delivered across the city.</p>
          {/* TODO(owner): replace with the real ABN once registered */}
          <p>ABN {ABN}</p>
        </div>
        <nav aria-label="Shop" className="flex flex-col gap-2">
          <p className="font-medium text-stone-900">Shop</p>
          <Link href="/shop" className="hover:underline">All bouquets</Link>
          <Link href="/builder" className="hover:underline">Design your own</Link>
          <Link href="/delivery" className="hover:underline">Delivery information</Link>
          <Link href="/account" className="hover:underline">Your account</Link>
        </nav>
        <nav aria-label="Legal" className="flex flex-col gap-2">
          <p className="font-medium text-stone-900">The fine print</p>
          <Link href="/terms" className="hover:underline">Terms &amp; conditions</Link>
          <Link href="/refunds" className="hover:underline">Refunds &amp; substitutions</Link>
          <Link href="/privacy" className="hover:underline">Privacy policy</Link>
        </nav>
      </div>
      <p className="border-t border-stone-100 py-4 text-center text-xs text-stone-500">
        Prices in AUD and include GST. Flowers may be substituted with similar ones of equal or greater value.
      </p>
    </footer>
  );
}
