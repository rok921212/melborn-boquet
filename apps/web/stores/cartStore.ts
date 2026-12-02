"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { CartItem } from "@bloom/shared";

/**
 * Cart lives in the browser (localStorage). Each line carries display info for instant UI;
 * prices are previews only — the API re-prices everything via POST /cart/quote and /checkout.
 */
export interface CartLine {
  key: string; // stable id: `${type}:${refId}`
  item: CartItem;
  name: string;
  unitPriceCents: number; // preview only
  thumbnailUrl?: string | null;
}

interface CartState {
  lines: CartLine[];
  postcode: string;
  couponCode: string;
  drawerOpen: boolean;
  add(line: Omit<CartLine, "key">): void;
  remove(key: string): void;
  setQty(key: string, quantity: number): void;
  clear(): void;
  setPostcode(p: string): void;
  setCouponCode(c: string): void;
  openDrawer(open?: boolean): void;
}

const MAX_QTY: Record<CartItem["type"], number> = { PRODUCT: 20, CUSTOM_DESIGN: 5, ADDON: 20 };

export const refIdOf = (item: CartItem) =>
  item.type === "PRODUCT" ? item.productSizeId : item.type === "ADDON" ? item.addonId : item.designId;

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      postcode: "",
      couponCode: "",
      drawerOpen: false,
      add: (line) =>
        set((s) => {
          const key = `${line.item.type}:${refIdOf(line.item)}`;
          const existing = s.lines.find((l) => l.key === key);
          if (existing) {
            const quantity = Math.min(existing.item.quantity + line.item.quantity, MAX_QTY[line.item.type]);
            return {
              lines: s.lines.map((l) => (l.key === key ? { ...l, item: { ...l.item, quantity } as CartItem } : l)),
              drawerOpen: true,
            };
          }
          return { lines: [...s.lines, { ...line, key }], drawerOpen: true };
        }),
      remove: (key) => set((s) => ({ lines: s.lines.filter((l) => l.key !== key) })),
      setQty: (key, quantity) =>
        set((s) => ({
          lines: s.lines.map((l) =>
            l.key === key
              ? { ...l, item: { ...l.item, quantity: Math.max(1, Math.min(quantity, MAX_QTY[l.item.type])) } as CartItem }
              : l,
          ),
        })),
      clear: () => set({ lines: [], couponCode: "" }),
      setPostcode: (postcode) => set({ postcode }),
      setCouponCode: (couponCode) => set({ couponCode }),
      openDrawer: (open = true) => set({ drawerOpen: open }),
    }),
    {
      name: "bloom-cart",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ lines: s.lines, postcode: s.postcode, couponCode: s.couponCode }),
    },
  ),
);

export const cartItems = (lines: CartLine[]): CartItem[] => lines.map((l) => l.item);
export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.item.quantity, 0);
