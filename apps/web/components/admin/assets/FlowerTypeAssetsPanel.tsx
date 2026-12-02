"use client";

/**
 * Builder catalogue → Flower type → "3D assets" (PROJECT_PLAN_v2 §8.4 / §8.8 task 7): LOD0/1/2 models and shared
 * maps with sizes against the §8.5 budgets, per-colour albedo upload or hue shift, and a live preview.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useApiData } from "../hooks";
import { Btn, ErrorBox, inputCls, labelCls, Loading } from "../ui";
import { uploadFile } from "../upload";
import {
  budgetLevel,
  formatBytes,
  LODS,
  levelCls,
  MAPS,
  MAX_UPLOAD_BYTES,
  MODEL_ACCEPT,
  TEXTURE_ACCEPT,
  TIER_BUDGETS,
  tierBytes,
  type FlowerTypeAssets,
  type LodKey,
  type MapKey,
  type TierId,
  type VariantAssets,
} from "./budgets";
import type { PreviewStats } from "./FlowerAssetPreview";
import { LazyFlowerAssetPreview } from "./lazy";

type AssetKey = LodKey | MapKey;
/** Unsaved albedo / hue of the colour being previewed. */
type LiveVariant = { albedoUrl: string | null; hueShiftDeg: number | null };
const ASSET_KEYS: AssetKey[] = [...LODS.map((l) => l.key), ...MAPS.map((m) => m.key)];

// ---------------------------------------------------------------- file sizes

/** Sizes of asset URLs: from files uploaded in this session, otherwise a HEAD request (Content-Length). */
function useUrlSizes(urls: string[], known: Record<string, number>) {
  const [fetched, setFetched] = useState<Record<string, number | null>>({});
  const missing = urls.filter((u) => u && !(u in known) && !(u in fetched));
  const missingKey = missing.join("\n");

  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    const list = missingKey.split("\n");
    Promise.all(
      list.map(async (u) => {
        try {
          const res = await fetch(u, { method: "HEAD" });
          const len = res.ok ? Number(res.headers.get("content-length")) : NaN;
          return [u, Number.isFinite(len) && len > 0 ? len : null] as const;
        } catch {
          return [u, null] as const;
        }
      }),
    ).then((pairs) => {
      if (!cancelled) setFetched((s) => ({ ...s, ...Object.fromEntries(pairs) }));
    });
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  return useCallback(
    (url: string | null | undefined): number | null => {
      if (!url) return null;
      if (url in known) return known[url]!;
      return fetched[url] ?? null;
    },
    [known, fetched],
  );
}

// ---------------------------------------------------------------- small pieces

function UploadButton({ accept, label = "Upload", onFile, disabled }: { accept: string; label?: string; onFile: (file: File) => Promise<void>; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <label
        className={`inline-flex cursor-pointer items-center whitespace-nowrap rounded-md border border-dashed border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50 ${disabled || busy ? "pointer-events-none opacity-60" : ""}`}
      >
        {busy ? "Uploading…" : label}
        <input
          type="file"
          className="sr-only"
          accept={accept}
          disabled={disabled || busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > MAX_UPLOAD_BYTES) {
              setErr(`${file.name} is ${formatBytes(file.size)}; uploads are limited to ${formatBytes(MAX_UPLOAD_BYTES)}`);
              return;
            }
            setBusy(true);
            setErr(null);
            try {
              await onFile(file);
            } catch (ex) {
              setErr(errorMessage(ex));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {err ? <span className="mt-1 max-w-56 text-xs text-red-700">{err}</span> : null}
    </span>
  );
}

function AssetRow({
  label,
  help,
  value,
  onChange,
  accept,
  size,
  sizeCls,
}: {
  label: string;
  help: string;
  value: string;
  onChange: (url: string, file?: File) => void;
  accept: string;
  size: number | null;
  sizeCls?: string;
}) {
  return (
    <div className="grid gap-1 border-b border-stone-100 py-2 last:border-0 sm:grid-cols-[10rem_1fr_auto_auto] sm:items-center sm:gap-3">
      <div>
        <p className="text-sm font-medium text-stone-800">{label}</p>
        <p className="text-xs text-stone-500">{help}</p>
      </div>
      <input aria-label={`${label} URL`} className={`${inputCls} font-mono text-xs`} value={value} placeholder="No file — upload or paste a URL" onChange={(e) => onChange(e.target.value)} />
      <span className={`text-xs tabular-nums ${value ? (sizeCls ?? "text-stone-600") : "text-stone-400"}`} title="File size">
        {value ? formatBytes(size) : "—"}
      </span>
      <span className="flex items-center gap-1">
        <UploadButton
          accept={accept}
          onFile={async (file) => {
            const url = await uploadFile(file, "models");
            onChange(url, file);
          }}
        />
        {value ? (
          <button type="button" className="px-1 text-xs text-stone-500 underline" onClick={() => onChange("")} aria-label={`Clear ${label}`}>
            Clear
          </button>
        ) : null}
      </span>
    </div>
  );
}

function VariantRow({
  variant,
  selected,
  onSelect,
  onSaved,
  onLive,
  rememberSize,
  sizeOf,
}: {
  variant: VariantAssets;
  selected: boolean;
  onSelect: (draft: LiveVariant) => void;
  onSaved: (v: VariantAssets) => void;
  onLive: (draft: LiveVariant) => void;
  rememberSize: (url: string, bytes: number) => void;
  sizeOf: (url: string | null | undefined) => number | null;
}) {
  const [albedoUrl, setAlbedoUrl] = useState(variant.albedoUrl ?? "");
  const [hue, setHue] = useState<number | null>(variant.hueShiftDeg ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = albedoUrl !== (variant.albedoUrl ?? "") || hue !== (variant.hueShiftDeg ?? null);
  const albedoSize = sizeOf(albedoUrl || null);

  const setLiveHue = (deg: number | null) => {
    setHue(deg);
    if (selected) onLive({ albedoUrl: albedoUrl.trim() || null, hueShiftDeg: deg });
  };
  const setLiveAlbedo = (url: string) => {
    setAlbedoUrl(url);
    if (selected) onLive({ albedoUrl: url.trim() || null, hueShiftDeg: hue });
  };

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const res = await api.patch<{ item: VariantAssets }>(`/admin/flowers/${variant.id}`, { albedoUrl: albedoUrl.trim() || null, hueShiftDeg: hue });
      onSaved(res.item);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`rounded-md border p-3 ${selected ? "border-rose-300 bg-rose-50/40" : "border-stone-200"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 text-sm font-medium">
          <input type="radio" name="preview-variant" className="accent-rose-700" checked={selected} onChange={() => onSelect({ albedoUrl: albedoUrl.trim() || null, hueShiftDeg: hue })} />
          <span className="inline-block h-4 w-4 rounded-full border border-stone-300" style={{ background: variant.colourHex }} aria-hidden="true" />
          {variant.colourName}
          {!variant.active ? <span className="text-xs font-normal text-stone-400">(inactive)</span> : null}
        </label>
        <span className="ml-auto text-xs text-stone-500">{albedoUrl ? `Albedo ${formatBytes(albedoSize)}` : hue !== null ? `Hue shift ${hue}°` : "Tinted with the colour hex"}</span>
      </div>
      <div className="mt-2 grid gap-3 lg:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor={`albedo-${variant.id}`}>
            Albedo texture (rose_{variant.colourName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}_albedo.ktx2)
          </label>
          <div className="mt-1 flex items-center gap-2">
            <input id={`albedo-${variant.id}`} className={`${inputCls} font-mono text-xs`} value={albedoUrl} placeholder="Upload or paste a URL" onChange={(e) => setLiveAlbedo(e.target.value)} />
            <UploadButton
              accept={TEXTURE_ACCEPT}
              onFile={async (file) => {
                const url = await uploadFile(file, "models");
                rememberSize(url, file.size);
                setLiveAlbedo(url);
              }}
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label className={labelCls} htmlFor={`hue-${variant.id}`}>
              Hue shift {hue === null ? "(off)" : `${hue}°`}
            </label>
            <label className="inline-flex items-center gap-1 text-xs text-stone-600">
              <input type="checkbox" className="accent-rose-700" checked={hue !== null} onChange={(e) => setLiveHue(e.target.checked ? 0 : null)} />
              Use hue shift
            </label>
          </div>
          <input
            id={`hue-${variant.id}`}
            type="range"
            min={-180}
            max={180}
            step={1}
            disabled={hue === null}
            value={hue ?? 0}
            onChange={(e) => setLiveHue(Number(e.target.value))}
            className="mt-2 w-full accent-rose-700"
          />
          <p className="text-xs text-stone-500">Rotates the albedo&apos;s hue where the type&apos;s mask is white (sepals and stem stay put).</p>
        </div>
      </div>
      <ErrorBox error={err} />
      <div className="mt-2 flex gap-2">
        <Btn variant="primary" disabled={!dirty || busy} onClick={save}>
          {busy ? "Saving…" : "Save colour"}
        </Btn>
        {dirty ? (
          <Btn
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setAlbedoUrl(variant.albedoUrl ?? "");
              setHue(variant.hueShiftDeg ?? null);
              if (selected) onLive({ albedoUrl: variant.albedoUrl ?? null, hueShiftDeg: variant.hueShiftDeg ?? null });
            }}
          >
            Reset
          </Btn>
        ) : null}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- panel

export function FlowerTypeAssetsPanel({ typeId, onClose, onSaved }: { typeId: string; onClose: () => void; onSaved?: () => void }) {
  const types = useApiData<{ items: FlowerTypeAssets[] }>("/admin/flower-types");
  const flowers = useApiData<{ items: VariantAssets[] }>("/admin/flowers");
  const type = types.data?.items.find((t) => t.id === typeId) ?? null;
  if (types.loading && !types.data) return <Loading />;
  if (!type) return <ErrorBox error={types.error ?? "Flower type not found"} />;
  return (
    <PanelBody
      key={type.id}
      type={type}
      variants={(flowers.data?.items ?? []).filter((v) => v.flowerTypeId === type.id)}
      onClose={onClose}
      onSaved={() => {
        types.reload();
        onSaved?.();
      }}
      onVariantSaved={flowers.reload}
    />
  );
}

function PanelBody({
  type,
  variants,
  onClose,
  onSaved,
  onVariantSaved,
}: {
  type: FlowerTypeAssets;
  variants: VariantAssets[];
  onClose: () => void;
  onSaved: () => void;
  onVariantSaved: () => void;
}) {
  const initial = useMemo(() => Object.fromEntries(ASSET_KEYS.map((k) => [k, type[k] ?? ""])) as Record<AssetKey, string>, [type]);
  const [draft, setDraft] = useState<Record<AssetKey, string>>(initial);
  const [knownSizes, setKnownSizes] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [previewLod, setPreviewLod] = useState<LodKey | "modelUrl">(() => LODS.find((l) => type[l.key])?.key ?? "lod2Url");
  const [variantId, setVariantId] = useState<string | null>(null);
  const [live, setLive] = useState<(LiveVariant & { id: string }) | null>(null);
  const [stats, setStats] = useState<PreviewStats | null>(null);
  const [localVariants, setLocalVariants] = useState<Record<string, VariantAssets>>({});

  const allVariants = variants.map((v) => localVariants[v.id] ?? v);
  const selectedVariant = allVariants.find((v) => v.id === variantId) ?? allVariants[0] ?? null;
  const draftType: FlowerTypeAssets = { ...type, ...Object.fromEntries(ASSET_KEYS.map((k) => [k, draft[k].trim() || null])) };

  const rememberSize = useCallback((url: string, bytes: number) => setKnownSizes((s) => ({ ...s, [url]: bytes })), []);
  const urls = [...ASSET_KEYS.map((k) => draft[k].trim()), ...allVariants.map((v) => v.albedoUrl ?? "")].filter(Boolean);
  const sizeOf = useUrlSizes(urls, knownSizes);

  const changed = ASSET_KEYS.filter((k) => draft[k].trim() !== (initial[k] ?? ""));

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.patch(`/admin/flower-types/${type.id}`, Object.fromEntries(changed.map((k) => [k, draft[k].trim() || null])));
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const tiers = (Object.keys(TIER_BUDGETS) as TierId[]).map((tier) => {
    const { bytes, unknown, hasLod } = tierBytes(draftType, allVariants, tier, sizeOf);
    return { tier, bytes, unknown, hasLod, level: budgetLevel(bytes, TIER_BUDGETS[tier].maxBytes) };
  });
  const tierOf = (lod: LodKey) => tiers.find((t) => TIER_BUDGETS[t.tier].lod === lod)!;
  const onStats = useCallback((s: PreviewStats | null) => setStats(s), []);
  const lodTarget = LODS.find((l) => l.key === previewLod);
  const liveForSelected = live && selectedVariant && live.id === selectedVariant.id ? live : null;
  const previewVariant = selectedVariant && liveForSelected ? { ...selectedVariant, albedoUrl: liveForSelected.albedoUrl, hueShiftDeg: liveForSelected.hueShiftDeg } : selectedVariant;

  return (
    <section aria-label={`3D assets for ${type.name}`} className="mb-4 rounded-md border border-rose-100 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">3D assets — {type.name}</h3>
          <p className="text-xs text-stone-500">
            Built with <code>assets-pipeline</code> (see docs/ASSET_SPEC.md). Uploads go to the <code>models</code> folder (.glb, .ktx2, .png, .webp, ≤ 8 MB).
          </p>
        </div>
        <Btn variant="ghost" onClick={onClose}>
          Close
        </Btn>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Models</h4>
          {LODS.map((l) => {
            const t = tierOf(l.key);
            return (
              <AssetRow
                key={l.key}
                label={l.label}
                help={l.tris}
                accept={MODEL_ACCEPT}
                value={draft[l.key]}
                size={sizeOf(draft[l.key].trim())}
                sizeCls={levelCls[budgetLevel(sizeOf(draft[l.key].trim()) ?? 0, TIER_BUDGETS[t.tier].maxBytes)]}
                onChange={(url, file) => {
                  if (file) rememberSize(url, file.size);
                  setDraft((d) => ({ ...d, [l.key]: url }));
                  setSaved(false);
                }}
              />
            );
          })}
          <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-stone-500">Shared maps (all colours, all LODs)</h4>
          {MAPS.map((m) => (
            <AssetRow
              key={m.key}
              label={m.label}
              help={m.help}
              accept={TEXTURE_ACCEPT}
              value={draft[m.key]}
              size={sizeOf(draft[m.key].trim())}
              onChange={(url, file) => {
                if (file) rememberSize(url, file.size);
                setDraft((d) => ({ ...d, [m.key]: url }));
                setSaved(false);
              }}
            />
          ))}

          <table className="mt-4 w-full text-sm">
            <caption className="mb-1 text-left text-xs font-semibold uppercase tracking-wide text-stone-500">Download per tier vs budget (§8.5)</caption>
            <thead className="text-left text-xs text-stone-500">
              <tr>
                <th scope="col" className="py-1 font-medium">
                  Tier
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  LOD + maps + largest albedo
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  Budget
                </th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((t) => (
                <tr key={t.tier} className="border-t border-stone-100">
                  <td className="py-1">{TIER_BUDGETS[t.tier].label}</td>
                  <td className={`py-1 text-right tabular-nums ${t.hasLod ? levelCls[t.level] : "text-stone-400"}`}>
                    {t.hasLod ? (
                      <>
                        {t.unknown ? "≥ " : ""}
                        {formatBytes(t.bytes)}
                        {t.level === "over" ? " — over budget" : t.level === "warn" ? " — close to budget" : ""}
                      </>
                    ) : (
                      "no model"
                    )}
                  </td>
                  <td className="py-1 text-right tabular-nums text-stone-500">{formatBytes(TIER_BUDGETS[t.tier].maxBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-stone-500">
            Uses the uploaded (1K) maps for every tier; the pipeline&apos;s <code>budget</code> command checks the exact 2K/512 sets.
            {tiers.some((t) => t.unknown) ? " Sizes marked ≥ include files whose size the server didn't report." : ""}
          </p>

          <ErrorBox error={error} />
          <div className="mt-3 flex items-center gap-2">
            <Btn variant="primary" disabled={busy || changed.length === 0} onClick={save}>
              {busy ? "Saving…" : "Save 3D assets"}
            </Btn>
            {changed.length ? (
              <Btn variant="ghost" disabled={busy} onClick={() => setDraft(initial)}>
                Discard changes
              </Btn>
            ) : saved ? (
              <span className="text-xs text-emerald-700">Saved ✓</span>
            ) : null}
          </div>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center gap-1" role="group" aria-label="Level of detail">
            {LODS.map((l, i) => (
              <Btn key={l.key} variant={previewLod === l.key ? "primary" : "secondary"} className="px-2 py-1 text-xs" disabled={!draftType[l.key]} onClick={() => setPreviewLod(l.key)}>
                LOD{i}
              </Btn>
            ))}
            {type.modelUrl ? (
              <Btn variant={previewLod === "modelUrl" ? "primary" : "secondary"} className="px-2 py-1 text-xs" onClick={() => setPreviewLod("modelUrl")}>
                v1 model
              </Btn>
            ) : null}
          </div>
          <LazyFlowerAssetPreview type={draftType} variant={previewVariant} lod={previewLod} onStats={onStats} />
          <p className="mt-1 text-xs tabular-nums text-stone-600" aria-live="polite">
            {stats ? (
              <>
                {stats.triangles.toLocaleString("en-AU")} triangles · {stats.meshes} mesh{stats.meshes === 1 ? "" : "es"}
                {lodTarget ? <span className="text-stone-500"> (target {lodTarget.tris})</span> : null}
              </>
            ) : (
              " "
            )}
          </p>
          <p className="text-xs text-stone-500">Drag to orbit. Preview approximates the builder material (no translucency or post-FX).</p>
        </div>
      </div>

      <h4 className="mt-6 text-xs font-semibold uppercase tracking-wide text-stone-500">Colours — albedo texture or hue shift (§8.4)</h4>
      {allVariants.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500">No colour variants for this type yet. Add them in the Flowers tab.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {allVariants.map((v) => (
            <VariantRow
              key={v.id}
              variant={v}
              selected={selectedVariant?.id === v.id}
              onSelect={(draft) => {
                setVariantId(v.id);
                setLive({ id: v.id, ...draft });
              }}
              onLive={(draft) => setLive({ id: v.id, ...draft })}
              onSaved={(item) => {
                setLocalVariants((s) => ({ ...s, [v.id]: { ...v, ...item } }));
                setLive(null);
                onVariantSaved();
              }}
              rememberSize={rememberSize}
              sizeOf={sizeOf}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
