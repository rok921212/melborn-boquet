"use client";

import { useState } from "react";
import { formatAud, type ProductDto } from "@bloom/shared";
import { useCart } from "@/stores/cartStore";
import type { AddonDto } from "@/lib/catalog";
import { Button } from "@/components/ui";

const ADDON_EMOJI: [RegExp, string][] = [
  [/vase/i, "🏺"],
  [/choc/i, "🍫"],
  [/card/i, "💌"],
];
const addonEmoji = (name: string) => ADDON_EMOJI.find(([re]) => re.test(name))?.[1] ?? "🎁";

export function AddToCart({ product, addons }: { product: ProductDto; addons: AddonDto[] }) {
  const firstInStock = product.sizes.find((s) => s.inStock) ?? product.sizes[0];
  const [sizeId, setSizeId] = useState(firstInStock?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [chosenAddons, setChosenAddons] = useState<string[]>([]);
  const [added, setAdded] = useState(false);
  const add = useCart((s) => s.add);

  const size = product.sizes.find((s) => s.id === sizeId);
  const addonTotal = addons.filter((a) => chosenAddons.includes(a.id)).reduce((n, a) => n + a.priceCents, 0);
  const total = (size?.priceCents ?? 0) * quantity + addonTotal;

  function onAdd() {
    if (!size || !size.inStock) return;
    add({
      item: { type: "PRODUCT", productSizeId: size.id, quantity },
      name: `${product.name} — ${size.name}`,
      unitPriceCents: size.priceCents,
      thumbnailUrl: null,
    });
    for (const a of addons) {
      if (!chosenAddons.includes(a.id)) continue;
      add({ item: { type: "ADDON", addonId: a.id, quantity: 1 }, name: a.name, unitPriceCents: a.priceCents, thumbnailUrl: null });
    }
    setChosenAddons([]);
    setAdded(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium text-stone-800">Size</legend>
        <div className="grid grid-cols-3 gap-2">
          {product.sizes.map((s) => (
            <label
              key={s.id}
              className={`flex cursor-pointer flex-col items-center gap-0.5 rounded-2xl border p-3 text-center text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-rose-600 ${
                s.id === sizeId ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white hover:border-stone-500"
              } ${s.inStock ? "" : "cursor-not-allowed opacity-50"}`}
            >
              <input
                type="radio"
                name="size"
                value={s.id}
                checked={s.id === sizeId}
                disabled={!s.inStock}
                onChange={() => {
                  setSizeId(s.id);
                  setAdded(false);
                }}
                className="sr-only"
              />
              <span className="font-medium">{s.name}</span>
              <span className={s.id === sizeId ? "text-stone-200" : "text-stone-600"}>
                {s.inStock ? formatAud(s.priceCents) : "Sold out"}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {addons.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-stone-800">Add a little extra</legend>
          {addons.map((a) => (
            <label
              key={a.id}
              className={`flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-sm ${
                a.inStock ? "cursor-pointer hover:border-stone-400" : "opacity-50"
              }`}
            >
              <input
                type="checkbox"
                className="size-4 accent-rose-600"
                checked={chosenAddons.includes(a.id)}
                disabled={!a.inStock}
                onChange={(e) =>
                  setChosenAddons((xs) => (e.target.checked ? [...xs, a.id] : xs.filter((x) => x !== a.id)))
                }
              />
              <span aria-hidden className="text-xl">
                {addonEmoji(a.name)}
              </span>
              <span className="flex-1">{a.name}</span>
              <span className="text-stone-700">{a.inStock ? `+${formatAud(a.priceCents)}` : "Sold out"}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-full border border-stone-300 bg-white" role="group" aria-label="Quantity">
          <button
            type="button"
            className="px-4 py-2.5 text-lg leading-none disabled:opacity-40"
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            disabled={quantity <= 1}
            aria-label="Decrease quantity"
          >
            −
          </button>
          <span className="min-w-6 text-center" aria-live="polite">
            {quantity}
          </span>
          <button
            type="button"
            className="px-4 py-2.5 text-lg leading-none disabled:opacity-40"
            onClick={() => setQuantity((q) => Math.min(20, q + 1))}
            disabled={quantity >= 20}
            aria-label="Increase quantity"
          >
            +
          </button>
        </div>
        <Button size="lg" onClick={onAdd} disabled={!size?.inStock} className="flex-1" data-testid="add-to-cart">
          Add to cart · {formatAud(total)}
        </Button>
      </div>
      {added && (
        <p className="text-sm text-emerald-800" role="status">
          Added to your cart.
        </p>
      )}
    </div>
  );
}
