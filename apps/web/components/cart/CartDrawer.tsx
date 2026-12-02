"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useCart } from "@/stores/cartStore";
import { CartContents } from "./CartContents";

export function CartDrawer() {
  const open = useCart((s) => s.drawerOpen);
  const openDrawer = useCart((s) => s.openDrawer);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const visible = open && pathname !== "/cart" && pathname !== "/checkout";

  useEffect(() => {
    if (!visible) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") openDrawer(false);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prevFocus?.focus?.();
    };
  }, [visible, openDrawer]);

  if (!visible) return null;
  const close = () => openDrawer(false);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-stone-900/40" onClick={close} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-title"
        className="relative flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="cart-drawer-title" className="text-xl font-semibold">
            Your cart
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            className="rounded-full p-2 text-stone-600 hover:bg-stone-100"
            aria-label="Close cart"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <CartContents variant="drawer" onNavigate={close} />
      </aside>
    </div>
  );
}
