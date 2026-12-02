/**
 * Phase 8 asset fields and §8.5 budgets for the admin 3D-assets panel (same numbers as
 * assets-pipeline/pipeline.mjs and docs/ASSET_SPEC.md §7).
 */

export const KB = 1024;
export const MB = 1024 * 1024;

export type LodKey = "lod0Url" | "lod1Url" | "lod2Url";
export type MapKey = "normalMapUrl" | "roughnessMapUrl" | "aoMapUrl" | "thicknessMapUrl" | "maskMapUrl";

export interface FlowerTypeAssets {
  id: string;
  name: string;
  modelUrl: string;
  lod0Url?: string | null;
  lod1Url?: string | null;
  lod2Url?: string | null;
  normalMapUrl?: string | null;
  roughnessMapUrl?: string | null;
  aoMapUrl?: string | null;
  thicknessMapUrl?: string | null;
  maskMapUrl?: string | null;
}

export interface VariantAssets {
  id: string;
  flowerTypeId: string;
  colourName: string;
  colourHex: string;
  active: boolean;
  albedoUrl?: string | null;
  hueShiftDeg?: number | null;
}

export const LODS: { key: LodKey; label: string; tris: string; tier: TierId }[] = [
  { key: "lod0Url", label: "LOD0 (High)", tris: "25–40k triangles", tier: "high" },
  { key: "lod1Url", label: "LOD1 (Balanced)", tris: "8–15k triangles", tier: "balanced" },
  { key: "lod2Url", label: "LOD2 (Low, first paint)", tris: "2–5k triangles", tier: "low" },
];

export const MAPS: { key: MapKey; label: string; help: string }[] = [
  { key: "normalMapUrl", label: "Normal", help: "Tangent space, OpenGL +Y. KTX2 UASTC" },
  { key: "roughnessMapUrl", label: "Roughness", help: "Linear grayscale. KTX2 ETC1S" },
  { key: "aoMapUrl", label: "Ambient occlusion", help: "Baked high → low. KTX2 ETC1S" },
  { key: "thicknessMapUrl", label: "Thickness", help: "White = thin/translucent. KTX2 ETC1S" },
  { key: "maskMapUrl", label: "Hue mask", help: "White = petal (hue shifts), black = keep" },
];

export type TierId = "high" | "balanced" | "low";

export const TIER_BUDGETS: Record<TierId, { label: string; lod: LodKey; maxBytes: number }> = {
  high: { label: "High", lod: "lod0Url", maxBytes: 2.5 * MB },
  balanced: { label: "Balanced", lod: "lod1Url", maxBytes: 800 * KB },
  low: { label: "Low", lod: "lod2Url", maxBytes: 300 * KB },
};

export const MODEL_ACCEPT = ".glb,model/gltf-binary";
export const TEXTURE_ACCEPT = ".ktx2,.png,.webp,image/ktx2,image/png,image/webp";
export const MAX_UPLOAD_BYTES = 8 * MB;

export type BudgetLevel = "ok" | "warn" | "over";

/** ok below 85 % of the budget, warn up to 100 %, over beyond. */
export function budgetLevel(bytes: number, maxBytes: number): BudgetLevel {
  if (bytes > maxBytes) return "over";
  if (bytes > maxBytes * 0.85) return "warn";
  return "ok";
}

export const levelCls: Record<BudgetLevel, string> = {
  ok: "text-emerald-700",
  warn: "text-amber-700",
  over: "font-semibold text-red-700",
};

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n >= MB) return `${(n / MB).toFixed(2)} MB`;
  if (n >= KB) return `${Math.round(n / KB)} KB`;
  return `${n} B`;
}

/**
 * Bytes a device downloads for one flower type at a tier: that tier's LOD + every shared map + the largest
 * colour albedo. Unknown sizes count as 0 and are reported, so the caller can show "≥".
 */
export function tierBytes(
  type: FlowerTypeAssets,
  variants: VariantAssets[],
  tier: TierId,
  sizeOf: (url: string | null | undefined) => number | null,
): { bytes: number; unknown: number; hasLod: boolean } {
  let unknown = 0;
  const add = (url: string | null | undefined) => {
    if (!url) return 0;
    const n = sizeOf(url);
    if (n === null) unknown++;
    return n ?? 0;
  };
  const lodUrl = type[TIER_BUDGETS[tier].lod];
  let bytes = add(lodUrl);
  for (const m of MAPS) bytes += add(type[m.key]);
  const albedos = variants.map((v) => add(v.albedoUrl));
  bytes += albedos.length ? Math.max(...albedos) : 0;
  return { bytes, unknown, hasLod: Boolean(lodUrl) };
}
