"use client";

import { formatAud } from "@bloom/shared";
import { centsToDollars, dollarsToCents } from "@/components/admin/hooks";
import type { FieldDef } from "@/components/admin/ResourceForm";
import { ActiveBadge, ResourceCrud } from "@/components/admin/ResourceTable";
import { Btn, inputCls, PageHeader } from "@/components/admin/ui";

interface Size {
  id?: string;
  name: string;
  priceCents: number;
  stock: number | null;
  sortOrder: number;
}

interface Product {
  id: string;
  slug: string;
  name: string;
  description: string;
  images: string[];
  occasions: string[];
  colours: string[];
  flowerTypes: string[];
  featured: boolean;
  active: boolean;
  sizes: Size[];
}

interface SizeRow {
  id?: string;
  name: string;
  price: string;
  stock: string;
}

const sizesField: FieldDef = {
  name: "sizes",
  label: "Sizes",
  type: "custom",
  help: "Price in dollars (GST-inclusive). Leave stock blank for made-to-order.",
  toForm: (v) =>
    ((v as Size[] | undefined) ?? [{ name: "Standard", priceCents: 0, stock: null, sortOrder: 0 }])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s): SizeRow => ({ id: s.id, name: s.name, price: centsToDollars(s.priceCents), stock: s.stock === null ? "" : String(s.stock) })),
  fromForm: (v) =>
    (v as SizeRow[]).map((r, i) => ({
      ...(r.id ? { id: r.id } : {}),
      name: r.name.trim(),
      priceCents: dollarsToCents(r.price) ?? Number.NaN,
      stock: r.stock.trim() === "" ? null : Number(r.stock),
      sortOrder: i,
    })),
  validate: (v) => {
    const sizes = v as Size[];
    if (sizes.length === 0) return "Add at least one size";
    if (sizes.some((s) => !s.name)) return "Every size needs a name";
    if (sizes.some((s) => !Number.isInteger(s.priceCents) || s.priceCents <= 0)) return "Every size needs a price above $0";
    if (sizes.some((s) => s.stock !== null && (!Number.isInteger(s.stock) || s.stock < 0))) return "Stock must be a whole number";
    return null;
  },
  render: ({ value, onChange, id }) => {
    const rows = value as SizeRow[];
    const set = (i: number, patch: Partial<SizeRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    return (
      <div id={id} className="space-y-2">
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="grid grid-cols-[1fr_7rem_6rem_auto] items-center gap-2">
            <input aria-label={`Size ${i + 1} name`} className={inputCls} value={r.name} placeholder="Standard" onChange={(e) => set(i, { name: e.target.value })} />
            <input aria-label={`Size ${i + 1} price`} inputMode="decimal" className={inputCls} value={r.price} placeholder="$ 89.00" onChange={(e) => set(i, { price: e.target.value })} />
            <input aria-label={`Size ${i + 1} stock`} type="number" className={inputCls} value={r.stock} placeholder="∞" onChange={(e) => set(i, { stock: e.target.value })} />
            <div className="flex gap-1">
              <Btn variant="ghost" aria-label={`Move size ${i + 1} up`} disabled={i === 0} onClick={() => onChange(rows.map((x, j) => (j === i - 1 ? rows[i] : j === i ? rows[i - 1] : x)))}>
                ↑
              </Btn>
              <Btn variant="ghost" aria-label={`Remove size ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                ✕
              </Btn>
            </div>
          </div>
        ))}
        <Btn onClick={() => onChange([...rows, { name: "", price: "", stock: "" }])}>Add size</Btn>
      </div>
    );
  },
};

const fields: FieldDef[] = [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "slug", label: "URL slug", type: "text", required: true, help: "Lowercase, dashes, e.g. blush-garden", validate: (v) => (/^[a-z0-9-]+$/.test(String(v)) ? null : "Slug may only contain a–z, 0–9 and dashes") },
  { name: "description", label: "Description", type: "textarea" },
  { name: "images", label: "Photos", type: "images", folder: "products" },
  { name: "occasions", label: "Occasions", type: "list", placeholder: "birthday, anniversary" },
  { name: "colours", label: "Colours", type: "list", placeholder: "pink, white" },
  { name: "flowerTypes", label: "Flower types", type: "list", placeholder: "rose, peony" },
  sizesField,
  { name: "featured", label: "Featured on the home page", type: "checkbox" },
  { name: "active", label: "Active (visible in the shop)", type: "checkbox" },
];

export default function AdminProductsPage() {
  return (
    <>
      <PageHeader title="Products" />
      <ResourceCrud<Product>
        path="/admin/products"
        title="Ready-made bouquets"
        singular="Product"
        fields={fields}
        defaults={{ active: true, images: [] }}
        deleteLabel="Deactivate"
        canDelete={(p) => p.active}
        columns={[
          {
            label: "Product",
            render: (p) => (
              <div className="flex items-center gap-2">
                {p.images[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail
                  <img src={p.images[0]} alt="" className="h-10 w-10 rounded object-cover" />
                ) : (
                  <div className="h-10 w-10 rounded bg-stone-100" />
                )}
                <div>
                  <p className="font-medium">{p.name}</p>
                  <p className="text-xs text-stone-500">/{p.slug}</p>
                </div>
              </div>
            ),
          },
          { label: "Sizes", render: (p) => p.sizes.map((s) => `${s.name} ${formatAud(s.priceCents)}`).join(" · ") },
          { label: "Occasions", render: (p) => <span className="text-xs text-stone-600">{p.occasions.join(", ")}</span> },
          { label: "Status", render: (p) => (<span className="flex gap-1"><ActiveBadge active={p.active} />{p.featured ? <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-800">Featured</span> : null}</span>) },
        ]}
      />
    </>
  );
}
