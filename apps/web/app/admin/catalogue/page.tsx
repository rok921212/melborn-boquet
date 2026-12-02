"use client";

import { formatAud, SizeClassSchema, SlotListSchema, type Slot } from "@bloom/shared";
import { useState } from "react";
import { useApiData } from "@/components/admin/hooks";
import type { FieldDef } from "@/components/admin/ResourceForm";
import { ActiveBadge, ResourceCrud } from "@/components/admin/ResourceTable";
import { TemplatePreview } from "@/components/admin/TemplatePreview";
import { LODS, MAPS, TEXTURE_ACCEPT, type FlowerTypeAssets } from "@/components/admin/assets/budgets";
import { FlowerTypeAssetsPanel } from "@/components/admin/assets/FlowerTypeAssetsPanel";
import { inputCls, PageHeader, Tabs } from "@/components/admin/ui";

type Tab = "flowers" | "flower-types" | "templates" | "wraps" | "ribbons" | "addons";

type FlowerType = FlowerTypeAssets;
interface Flower {
  id: string;
  flowerTypeId: string;
  flowerType?: string | { name: string };
  flowerTypeName?: string;
  colourName: string;
  colourHex: string;
  sizeClass: string;
  priceCents: number;
  stock: number;
  lowStockAt: number;
  active: boolean;
  albedoUrl?: string | null;
  hueShiftDeg?: number | null;
}
interface Template {
  id: string;
  name: string;
  baseModelUrl: string;
  slots: Slot[];
  minStems: number;
  maxStems: number;
  basePriceCents: number;
  active: boolean;
}
interface Option {
  id: string;
  name: string;
  colourHex: string;
  textureUrl?: string | null;
  priceCents: number;
  active: boolean;
}
interface Addon {
  id: string;
  name: string;
  image: string | null;
  priceCents: number;
  stock: number | null;
  active: boolean;
}

const Swatch = ({ hex }: { hex: string }) => <span className="inline-block h-4 w-4 rounded-full border border-stone-300 align-middle" style={{ background: hex }} />;

const hexField = (name = "colourHex", label = "Colour"): FieldDef => ({
  name,
  label,
  type: "color",
  required: true,
  validate: (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v)) ? null : `${label} must be a hex colour like #e11d48`),
});

const flowerTypeName = (f: Flower) => (typeof f.flowerType === "string" ? f.flowerType : (f.flowerType?.name ?? f.flowerTypeName ?? ""));

type ParsedSlots = Slot[] | { invalid: string };

function parseSlots(text: string): ParsedSlots {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { invalid: `Slots: invalid JSON (${(e as Error).message})` };
  }
  const r = SlotListSchema.safeParse(json);
  if (!r.success) return { invalid: `Slots: ${r.error.issues.map((i) => `${i.path.join(".") || "list"} ${i.message}`).slice(0, 3).join("; ")}` };
  return r.data;
}

const slotsField: FieldDef = {
  name: "slots",
  label: "Slots (JSON)",
  type: "custom",
  help: 'Array of { id, position: [x,y,z], normal: [x,y,z], ring: "CENTER"|"INNER"|"OUTER", accepts: ["FOCAL", …] }. Positions in metres; the preview is a top-down x/z view.',
  toForm: (v) => JSON.stringify(v ?? [], null, 2),
  fromForm: (v) => parseSlots(String(v)),
  validate: (v) => ("invalid" in (v as object) ? (v as { invalid: string }).invalid : (v as Slot[]).length === 0 ? "Add at least one slot" : null),
  render: ({ value, onChange, id }) => {
    const parsed = parseSlots(String(value));
    return (
      <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
        <textarea id={id} className={`${inputCls} font-mono text-xs`} rows={16} spellCheck={false} value={String(value)} onChange={(e) => onChange(e.target.value)} />
        <div>
          {"invalid" in parsed ? (
            <p role="alert" className="max-w-56 text-xs text-red-700">
              {parsed.invalid}
            </p>
          ) : (
            <>
              <p className="mb-1 text-xs text-emerald-700">✓ {parsed.length} valid slots</p>
              <TemplatePreview slots={parsed} />
            </>
          )}
        </div>
      </div>
    );
  },
};

/** Optional hue shift (−180…180°); blank = off. */
const hueShiftField: FieldDef = {
  name: "hueShiftDeg",
  label: "Hue shift (3D)",
  type: "custom",
  help: "Alternative to an albedo texture: rotates the hue where the flower type's mask is white.",
  toForm: (v) => (typeof v === "number" ? v : null),
  fromForm: (v) => (typeof v === "number" ? v : null),
  validate: (v) => (v === null || (Number.isInteger(v) && (v as number) >= -180 && (v as number) <= 180) ? null : "Hue shift must be between -180 and 180"),
  render: ({ value, onChange, id }) => {
    const on = typeof value === "number";
    return (
      <div className="flex items-center gap-3">
        <label className="inline-flex items-center gap-1 text-xs text-stone-600">
          <input type="checkbox" className="accent-rose-700" checked={on} onChange={(e) => onChange(e.target.checked ? 0 : null)} />
          Use
        </label>
        <input
          id={id}
          type="range"
          min={-180}
          max={180}
          step={1}
          disabled={!on}
          value={on ? (value as number) : 0}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full max-w-72 accent-rose-700"
        />
        <span className="w-12 text-right text-xs tabular-nums">{on ? `${value as number}°` : "off"}</span>
      </div>
    );
  },
};

function assetSummary(t: FlowerType) {
  const lods = LODS.filter((l) => t[l.key]).length;
  const maps = MAPS.filter((m) => t[m.key]).length;
  if (!lods && !maps) return <span className="text-xs text-stone-400">Procedural (none)</span>;
  return (
    <span className="text-xs tabular-nums text-stone-600">
      {lods}/3 LODs · {maps}/5 maps
    </span>
  );
}

function FlowerTypesTab() {
  const [assetsFor, setAssetsFor] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <>
      {assetsFor ? <FlowerTypeAssetsPanel typeId={assetsFor} onClose={() => setAssetsFor(null)} onSaved={() => setTick((n) => n + 1)} /> : null}
      <ResourceCrud<FlowerType>
        key={tick}
        path="/admin/flower-types"
        title="Flower types"
        singular="Flower type"
        intro="Each type has one set of 3D models (LOD0–2) and shared maps; colours are added as flower variants. Open “3D assets” to upload and preview."
        fields={[
          { name: "name", label: "Name", type: "text", required: true, placeholder: "Rose" },
          { name: "modelUrl", label: "v1 model (.glb)", type: "image", folder: "models", accept: ".glb,model/gltf-binary", required: true, help: "Low-poly fallback; used when LOD2 is empty" },
        ]}
        extraActions={(t) => (
          <button type="button" className="px-2 text-sm text-stone-600 underline" onClick={() => setAssetsFor(assetsFor === t.id ? null : t.id)}>
            {assetsFor === t.id ? "Hide 3D assets" : "3D assets"}
          </button>
        )}
        columns={[
          { label: "Name", render: (t) => <span className="font-medium">{t.name}</span> },
          { label: "3D assets", render: assetSummary },
          { label: "v1 model", render: (t) => <span className="break-all font-mono text-xs text-stone-500">{t.modelUrl}</span> },
        ]}
      />
    </>
  );
}

function FlowersTab() {
  const types = useApiData<{ items: FlowerType[] }>("/admin/flower-types");
  const typeOptions = (types.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }));
  const fields: FieldDef[] = [
    { name: "flowerTypeId", label: "Flower type", type: "select", required: true, options: typeOptions },
    { name: "colourName", label: "Colour name", type: "text", required: true, placeholder: "Blush" },
    hexField(),
    { name: "sizeClass", label: "Size class", type: "select", required: true, options: SizeClassSchema.options.map((s) => ({ value: s, label: s.toLowerCase() })) },
    { name: "priceCents", label: "Price per stem", type: "money", required: true },
    { name: "stock", label: "Stock (stems)", type: "number" },
    { name: "lowStockAt", label: "Low-stock alert at", type: "number" },
    { name: "active", label: "Active in the builder", type: "checkbox" },
    {
      name: "albedoUrl",
      label: "Albedo texture (3D)",
      type: "image",
      folder: "models",
      accept: TEXTURE_ACCEPT,
      nullable: true,
      help: "This colour's base-colour texture, e.g. rose_red_albedo.ktx2. Preview it under Flower types → 3D assets.",
    },
    hueShiftField,
  ];
  if (types.loading && !types.data) return null;
  return (
    <ResourceCrud<Flower>
      path="/admin/flowers"
      title="Flower colours (variants)"
      singular="Flower"
      fields={fields}
      defaults={{ active: true, lowStockAt: 10, stock: 0, flowerTypeId: typeOptions[0]?.value ?? "", sizeClass: "MEDIUM" }}
      deleteLabel="Deactivate"
      canDelete={(f) => f.active}
      columns={[
        {
          label: "Flower",
          render: (f) => (
            <span className="inline-flex items-center gap-2">
              <Swatch hex={f.colourHex} /> {flowerTypeName(f) || types.data?.items.find((t) => t.id === f.flowerTypeId)?.name} — {f.colourName}
            </span>
          ),
        },
        { label: "Size", render: (f) => <span className="text-xs">{f.sizeClass.toLowerCase()}</span> },
        { label: "Price", className: "text-right tabular-nums", render: (f) => formatAud(f.priceCents) },
        { label: "Stock", className: "text-right tabular-nums", render: (f) => <span className={f.stock <= f.lowStockAt ? "font-semibold text-amber-700" : ""}>{f.stock}</span> },
        { label: "3D colour", render: (f) => <span className="text-xs text-stone-500">{f.albedoUrl ? "Albedo" : typeof f.hueShiftDeg === "number" ? `Hue ${f.hueShiftDeg}°` : "—"}</span> },
        { label: "Status", render: (f) => <ActiveBadge active={f.active} /> },
      ]}
    />
  );
}

function TemplatesTab() {
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <ResourceCrud<Template>
      path="/admin/templates"
      title="Bouquet templates"
      singular="Template"
      fields={[
        { name: "name", label: "Name", type: "text", required: true },
        { name: "baseModelUrl", label: "Base model (.glb)", type: "image", folder: "models", accept: ".glb,model/gltf-binary", required: true },
        { name: "minStems", label: "Min stems", type: "number", required: true },
        { name: "maxStems", label: "Max stems", type: "number", required: true },
        { name: "basePriceCents", label: "Base price (wrap + labour)", type: "money", required: true },
        { name: "active", label: "Active", type: "checkbox" },
        slotsField,
      ]}
      defaults={{ active: true, minStems: 5, maxStems: 25, slots: [] }}
      validate={(p) => {
        const min = p.minStems as number;
        const max = p.maxStems as number;
        if (min < 1 || max < min) return "Max stems must be at least min stems (and min ≥ 1)";
        if (Array.isArray(p.slots) && max > p.slots.length) return `Max stems (${max}) can't exceed the number of slots (${p.slots.length})`;
        return null;
      }}
      deleteLabel="Deactivate"
      canDelete={(t) => t.active}
      extraActions={(t) => (
        <button type="button" className="px-2 text-sm text-stone-600 underline" onClick={() => setPreview(preview === t.id ? null : t.id)}>
          {preview === t.id ? "Hide preview" : "Preview"}
        </button>
      )}
      columns={[
        {
          label: "Template",
          render: (t) => (
            <div>
              <p className="font-medium">{t.name}</p>
              {preview === t.id && Array.isArray(t.slots) ? (
                <div className="mt-2">
                  <TemplatePreview slots={t.slots} />
                </div>
              ) : null}
            </div>
          ),
        },
        { label: "Slots", className: "tabular-nums", render: (t) => (Array.isArray(t.slots) ? t.slots.length : "?") },
        { label: "Stems", className: "tabular-nums", render: (t) => `${t.minStems}–${t.maxStems}` },
        { label: "Base price", className: "text-right tabular-nums", render: (t) => formatAud(t.basePriceCents) },
        { label: "Status", render: (t) => <ActiveBadge active={t.active} /> },
      ]}
    />
  );
}

const optionColumns = [
  { label: "Name", render: (o: Option) => (<span className="inline-flex items-center gap-2"><Swatch hex={o.colourHex} /> {o.name}</span>) },
  { label: "Price", className: "text-right tabular-nums", render: (o: Option) => (o.priceCents ? formatAud(o.priceCents) : "Free") },
  { label: "Status", render: (o: Option) => <ActiveBadge active={o.active} /> },
];

export default function AdminCataloguePage() {
  const [tab, setTab] = useState<Tab>("flowers");
  return (
    <>
      <PageHeader title="Builder catalogue" />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "flowers", label: "Flowers" },
          { id: "flower-types", label: "Flower types" },
          { id: "templates", label: "Templates" },
          { id: "wraps", label: "Wraps" },
          { id: "ribbons", label: "Ribbons" },
          { id: "addons", label: "Add-ons" },
        ]}
      />
      {tab === "flowers" ? <FlowersTab /> : null}
      {tab === "flower-types" ? <FlowerTypesTab /> : null}
      {tab === "templates" ? <TemplatesTab /> : null}
      {tab === "wraps" ? (
        <ResourceCrud<Option>
          path="/admin/wraps"
          title="Wraps"
          singular="Wrap"
          fields={[
            { name: "name", label: "Name", type: "text", required: true },
            hexField(),
            { name: "textureUrl", label: "Texture image", type: "image", folder: "templates", nullable: true },
            { name: "priceCents", label: "Price", type: "money" },
            { name: "active", label: "Active", type: "checkbox" },
          ]}
          defaults={{ active: true, priceCents: 0, colourHex: "#d6c7a1" }}
          deleteLabel="Deactivate"
          canDelete={(o) => o.active}
          columns={optionColumns}
        />
      ) : null}
      {tab === "ribbons" ? (
        <ResourceCrud<Option>
          path="/admin/ribbons"
          title="Ribbons"
          singular="Ribbon"
          fields={[
            { name: "name", label: "Name", type: "text", required: true },
            hexField(),
            { name: "priceCents", label: "Price", type: "money" },
            { name: "active", label: "Active", type: "checkbox" },
          ]}
          defaults={{ active: true, priceCents: 0, colourHex: "#be123c" }}
          deleteLabel="Deactivate"
          canDelete={(o) => o.active}
          columns={optionColumns}
        />
      ) : null}
      {tab === "addons" ? (
        <ResourceCrud<Addon>
          path="/admin/addons"
          title="Add-ons"
          singular="Add-on"
          fields={[
            { name: "name", label: "Name", type: "text", required: true, placeholder: "Chocolates" },
            { name: "image", label: "Image", type: "image", folder: "products" },
            { name: "priceCents", label: "Price", type: "money", required: true },
            { name: "stock", label: "Stock", type: "number", nullable: true, help: "Blank = unlimited" },
            { name: "active", label: "Active", type: "checkbox" },
          ]}
          defaults={{ active: true }}
          deleteLabel="Deactivate"
          canDelete={(a) => a.active}
          columns={[
            { label: "Name", render: (a) => <span className="font-medium">{a.name}</span> },
            { label: "Price", className: "text-right tabular-nums", render: (a) => formatAud(a.priceCents) },
            { label: "Stock", className: "text-right tabular-nums", render: (a) => (a.stock === null ? "∞" : a.stock) },
            { label: "Status", render: (a) => <ActiveBadge active={a.active} /> },
          ]}
        />
      ) : null}
    </>
  );
}
