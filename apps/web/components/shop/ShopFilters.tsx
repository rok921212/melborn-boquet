"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Select } from "@/components/ui";
import { PRICE_RANGES, type ShopFilterValues } from "./filters";

interface Props {
  values: ShopFilterValues;
  occasions: string[];
  colours: string[];
  flowerTypes: string[];
}

/**
 * Filter bar. Works as a plain GET form without JS; with JS, every change updates the URL immediately.
 * The server page reads searchParams and fetches the filtered list.
 */
export function ShopFilters({ values, occasions, colours, flowerTypes }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function apply(form: HTMLFormElement) {
    const data = new FormData(form);
    const qs = new URLSearchParams();
    for (const [k, v] of data.entries()) if (typeof v === "string" && v) qs.set(k, v);
    const s = qs.toString();
    startTransition(() => router.replace(s ? `/shop?${s}` : "/shop", { scroll: false }));
  }

  const select = (name: keyof ShopFilterValues, label: string, options: { value: string; label: string }[]) => (
    <div className="flex min-w-36 flex-1 flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium uppercase tracking-wide text-stone-600">
        {label}
      </label>
      <Select id={`filter-${name}`} name={name} defaultValue={values[name] ?? ""}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
  const plain = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));

  return (
    <form
      method="get"
      action="/shop"
      onChange={(e) => apply(e.currentTarget)}
      onSubmit={(e) => {
        e.preventDefault();
        apply(e.currentTarget);
      }}
      className="flex flex-wrap items-end gap-3 rounded-2xl border border-stone-200 bg-white p-4"
      aria-label="Filter bouquets"
      aria-busy={pending || undefined}
    >
      {select("occasion", "Occasion", plain(occasions))}
      {select("colour", "Colour", plain(colours))}
      {select("flowerType", "Flower", plain(flowerTypes))}
      {select(
        "price",
        "Price",
        PRICE_RANGES.map((r) => ({ value: r.value, label: r.label })),
      )}
      <noscript>
        <button type="submit" className="rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white">
          Apply
        </button>
      </noscript>
      {pending && <span className="pb-3 text-sm text-stone-500">Updating…</span>}
    </form>
  );
}
