import Link from "next/link";
import { AccountLink } from "./AccountLink";
import { CartButton } from "./CartButton";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:rounded-full focus:bg-white focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href="/" className="text-xl font-semibold tracking-tight text-stone-900">
          bloom<span className="text-rose-600">.</span>
        </Link>
        <div className="flex items-center gap-1 text-sm font-medium text-stone-800 sm:gap-2">
          <Link href="/shop" className="rounded-full px-3 py-2 hover:bg-stone-100">
            Shop
          </Link>
          <Link href="/builder" className="hidden rounded-full px-3 py-2 hover:bg-stone-100 sm:inline-block">
            Design your own
          </Link>
          <Link href="/builder" className="rounded-full px-3 py-2 hover:bg-stone-100 sm:hidden">
            Design
          </Link>
          <AccountLink />
          <CartButton />
        </div>
      </nav>
    </header>
  );
}
