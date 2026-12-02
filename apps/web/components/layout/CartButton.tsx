"use client";

import { cartCount, useCart } from "@/stores/cartStore";
import { useHydrated } from "@/lib/useHydrated";

export function CartButton() {
  const hydrated = useHydrated();
  const count = useCart((s) => cartCount(s.lines));
  const openDrawer = useCart((s) => s.openDrawer);
  const shown = hydrated ? count : 0;

  return (
    <button
      type="button"
      onClick={() => openDrawer(true)}
      className="relative inline-flex items-center gap-2 rounded-full bg-stone-900 px-4 py-2 text-white hover:bg-stone-700"
      aria-label={`Open cart, ${shown} ${shown === 1 ? "item" : "items"}`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 7h12l-1 13H7L6 7Z" strokeLinejoin="round" />
        <path d="M9 7a3 3 0 0 1 6 0" />
      </svg>
      <span>Cart</span>
      <span className="min-w-5 rounded-full bg-white px-1.5 text-center text-xs font-semibold text-stone-900" data-testid="cart-count">
        {shown}
      </span>
    </button>
  );
}
