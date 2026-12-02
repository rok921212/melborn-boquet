/**
 * Rendering quality tiers for the 3D builder (PROJECT_PLAN_v2 §8.5).
 *
 * Everything in this file is pure (no three.js, no React) apart from the two tiny localStorage helpers at the
 * bottom, so tier selection can be unit tested and reasoned about in one place:
 *
 *   detected tier  = combineDetections(benchmark (detect-gpu), heuristic (cores / memory / renderer string))
 *   auto tier      = min(detected tier, fps cap)          ← the fps cap only ever moves DOWN (no flip-flop)
 *   live tier      = user preference ?? auto tier         ← an explicit user choice is always honoured
 *   capture tier   = captureTierFor(detected)             ← a single still frame can afford more than live
 *
 * Deliberately free of three.js imports: BuilderApp (initial bundle) uses it for the quality toggle.
 */

export type TierName = "high" | "balanced" | "low";
export type QualityPreference = "auto" | TierName;

export interface QualityTier {
  name: TierName;
  /** Label for the user toggle. */
  label: string;
  dpr: number | [number, number];
  /** Ground shadow technique. */
  shadows: "accumulative" | "contact" | "blob";
  /** Real shadow maps (needed by AccumulativeShadows; the key light also self-shadows the bouquet). */
  shadowMaps: boolean;
  /** Petal material. */
  material: "physical" | "standard-sheen" | "standard";
  /**
   * Post-processing. Balanced deliberately uses the canvas' native MSAA instead of an SMAA composer pass:
   * on tile-based mobile GPUs MSAA is nearly free while a composer adds two full-screen passes.
   */
  postFx: boolean;
  /** Vertex-shader wind sway; forces frameloop="always". */
  wind: boolean;
  /** Texture size: picks the `_2k` / 1K / `_512` file variant (see tierTextureUrl). */
  textureSize: 2048 | 1024 | 512;
  /** Asset LOD to stream (lod0 = 25–40k tris, lod1 = 8–15k, lod2 = 2–5k). Procedural kits follow the same level. */
  lod: 0 | 1 | 2;
  /** Leaf-scatter density on the foliage dome (0 = v1 plain dome). */
  foliage: number;
  /** Environment cube-map resolution for the procedural studio. */
  envResolution: number;
}

export const TIERS: Record<TierName, QualityTier> = {
  high: {
    name: "high",
    label: "High",
    dpr: [1, 2],
    shadows: "accumulative",
    shadowMaps: true,
    material: "physical",
    postFx: true,
    wind: true,
    textureSize: 2048,
    lod: 0,
    foliage: 1,
    envResolution: 256,
  },
  balanced: {
    name: "balanced",
    label: "Balanced",
    dpr: [1, 1.5],
    shadows: "contact",
    shadowMaps: false,
    material: "standard-sheen",
    postFx: false,
    wind: false,
    textureSize: 1024,
    lod: 1,
    foliage: 0.8,
    envResolution: 128,
  },
  low: {
    name: "low",
    label: "Battery saver",
    dpr: 1,
    shadows: "blob",
    shadowMaps: false,
    material: "standard",
    postFx: false,
    wind: false,
    textureSize: 512,
    lod: 2,
    foliage: 0,
    envResolution: 64,
  },
};

/** Weakest → strongest. */
export const TIER_ORDER: readonly TierName[] = ["low", "balanced", "high"];

/** Per-asset-tier triangle budgets per flower (§8.5). Procedural kits are checked against these in dev. */
export const TRIANGLE_BUDGET: Record<TierName, number> = { high: 40_000, balanced: 15_000, low: 5_000 };

const rank = (t: TierName) => TIER_ORDER.indexOf(t);
export const minTier = (a: TierName, b: TierName): TierName => (rank(a) <= rank(b) ? a : b);
export const maxTier = (a: TierName, b: TierName): TierName => (rank(a) >= rank(b) ? a : b);
export const stepDown = (t: TierName): TierName => TIER_ORDER[Math.max(0, rank(t) - 1)];

// ---------- detection ----------

/** Subset of detect-gpu's TierResult we rely on. */
export interface GpuBenchmark {
  /** 0 = unusable, 1 = ≥15 fps, 2 = ≥30 fps, 3 = ≥60 fps (detect-gpu's default tiers). */
  tier: number;
  isMobile?: boolean;
  type: "SSR" | "WEBGL_UNSUPPORTED" | "BLOCKLISTED" | "FALLBACK" | "BENCHMARK";
  fps?: number;
}

/** Map a detect-gpu result to a tier. Returns null when the benchmark didn't actually identify the GPU. */
export function tierFromBenchmark(b: GpuBenchmark): TierName | null {
  if (b.type === "WEBGL_UNSUPPORTED" || b.type === "BLOCKLISTED") return "low";
  if (b.type !== "BENCHMARK") return null; // FALLBACK / SSR → unknown GPU, let the heuristic decide
  if (b.tier >= 3) return "high"; // desktop GPUs and recent iPhones
  if (b.tier === 2) return "balanced"; // mid-range phones
  return "low";
}

export interface DeviceHints {
  cores?: number;
  memoryGb?: number;
  isMobile: boolean;
  /** UNMASKED_RENDERER_WEBGL string, if exposed. */
  renderer?: string;
  reducedMotion?: boolean;
}

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;
const INTEGRATED_OLD = /intel\(r\) (hd|uhd) graphics [2-5]\d{2}\b|mali-[gt]\d{1,2}\b|adreno \(tm\) [1-5]\d{2}\b|powervr/i;

/** Cheap offline guess used before (or instead of) the benchmark. */
export function heuristicTier(h: DeviceHints): TierName {
  if (h.renderer && SOFTWARE_RENDERER.test(h.renderer)) return "low";
  if ((h.memoryGb !== undefined && h.memoryGb <= 2) || (h.cores !== undefined && h.cores <= 2)) return "low";
  if (h.renderer && INTEGRATED_OLD.test(h.renderer)) return h.isMobile ? "low" : "balanced";
  // Phones start balanced unless the benchmark proves they can do more (recent iPhones → high).
  return h.isMobile ? "balanced" : "high";
}

/**
 * Combine benchmark + heuristic. The benchmark wins when it identified the GPU, but hard limits from the
 * heuristic (software renderer, ≤2 GB RAM) always cap it.
 */
export function combineDetections(benchmark: TierName | null, heuristic: TierName, hints: DeviceHints): TierName {
  const hardCap: TierName =
    (hints.renderer && SOFTWARE_RENDERER.test(hints.renderer)) || (hints.memoryGb !== undefined && hints.memoryGb <= 2)
      ? "low"
      : "high";
  return minTier(benchmark ?? heuristic, hardCap);
}

// ---------- fps governor (monotonic: steps down, never back up within a session) ----------

export interface GovernorState {
  /** Highest tier auto mode may use; null = uncapped. */
  cap: TierName | null;
  /** Timestamp (ms) of the last tier change; declines are ignored for `graceMs` after it (shader compiles stutter). */
  changedAt: number;
}

export const GOVERNOR_GRACE_MS = 4000;

export function initialGovernor(now: number): GovernorState {
  return { cap: null, changedAt: now };
}

/** fps dropped while rendering `current`: cap auto mode one tier lower (unless within the grace period). */
export function governorDecline(state: GovernorState, current: TierName, now: number, graceMs = GOVERNOR_GRACE_MS): GovernorState {
  if (now - state.changedAt < graceMs) return state;
  if (current === "low") return state;
  const cap = stepDown(current);
  return { cap: state.cap ? minTier(state.cap, cap) : cap, changedAt: now };
}

/** The tier the scene renders with. */
export function resolveTier(preference: QualityPreference, detected: TierName, gov: GovernorState): TierName {
  if (preference !== "auto") return preference;
  return gov.cap ? minTier(detected, gov.cap) : detected;
}

/** A single still frame (order thumbnail) can afford more than continuous rendering. */
export function captureTierFor(detected: TierName, live: TierName): TierName {
  return maxTier(live, detected === "low" ? "balanced" : "high");
}

/** Frame-time based decline check used when frameloop="demand" (PerformanceMonitor needs continuous frames). */
export function isSlow(frameMs: readonly number[], thresholdFps = 24): boolean {
  // Only consider back-to-back frames (an interaction); idle gaps of a demand loop are not slowness.
  const busy = frameMs.filter((ms) => ms < 250);
  if (busy.length < 45) return false;
  const avg = busy.reduce((a, b) => a + b, 0) / busy.length;
  return 1000 / avg < thresholdFps;
}

/**
 * Tier texture variant (asset convention shared with the admin pipeline): the catalogue stores the 1K url;
 * High uses `<name>_2k.<ext>` and Low `<name>_512.<ext>` next to it. Callers fall back to the stored url
 * when the variant 404s. Balanced (1K) returns the url unchanged.
 */
export function tierTextureUrl(url: string, tier: Pick<QualityTier, "textureSize">): string {
  const suffix = tier.textureSize === 2048 ? "_2k" : tier.textureSize === 512 ? "_512" : "";
  if (!suffix) return url;
  const m = /^(.*?)(\.[a-z0-9]+)?([?#].*)?$/i.exec(url);
  if (!m || !m[2]) return url;
  return `${m[1]}${suffix}${m[2]}${m[3] ?? ""}`;
}

// ---------- persisted user preference ----------

const PREF_KEY = "bloom-builder-quality";

export function readQualityPreference(): QualityPreference {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v === "high" || v === "balanced" || v === "low" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function writeQualityPreference(v: QualityPreference) {
  try {
    if (v === "auto") localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, v);
  } catch {
    /* private mode — ignore */
  }
}
