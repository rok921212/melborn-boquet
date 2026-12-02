"use client";

/**
 * Live quality-tier state for the 3D builder. Pure decisions live in ./quality.ts; this store only holds the
 * inputs (user preference, detected tier, fps governor, thumbnail override) and exposes the derived tier.
 */
import { create } from "zustand";
import {
  captureTierFor,
  combineDetections,
  governorDecline,
  heuristicTier,
  initialGovernor,
  readQualityPreference,
  resolveTier,
  tierFromBenchmark,
  TIERS,
  writeQualityPreference,
  type DeviceHints,
  type GovernorState,
  type QualityPreference,
  type QualityTier,
  type TierName,
} from "./quality";

interface QualityState {
  preference: QualityPreference;
  detected: TierName;
  detectedBy: "heuristic" | "benchmark";
  governor: GovernorState;
  /** Temporary override while rendering the order thumbnail. */
  captureTier: TierName | null;
  setPreference(p: QualityPreference): void;
  /** fps dropped on the live tier (auto mode only). */
  decline(): void;
  setCaptureTier(t: TierName | null): void;
}

const now = () => (typeof performance === "undefined" ? 0 : performance.now());

export function deviceHints(): DeviceHints {
  if (typeof navigator === "undefined") return { isMobile: false };
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const isMobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  return {
    cores: nav.hardwareConcurrency || undefined,
    memoryGb: nav.deviceMemory,
    isMobile,
    renderer: rendererString(),
    reducedMotion: typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  };
}

let rendererCache: string | undefined | null = null;
function rendererString(): string | undefined {
  if (rendererCache !== null) return rendererCache;
  rendererCache = undefined;
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      rendererCache = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "") || undefined;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    /* ignore */
  }
  return rendererCache;
}

export const useQuality = create<QualityState>()((set, get) => ({
  preference: "auto",
  detected: "balanced",
  detectedBy: "heuristic",
  governor: initialGovernor(0),
  captureTier: null,
  setPreference: (preference) => {
    writeQualityPreference(preference);
    set({ preference, governor: { ...get().governor, changedAt: now() } });
  },
  decline: () => {
    const s = get();
    if (s.preference !== "auto" || s.captureTier) return;
    const current = resolveTier(s.preference, s.detected, s.governor);
    const governor = governorDecline(s.governor, current, now());
    if (governor !== s.governor) {
      set({ governor });
      if (process.env.NODE_ENV !== "production") console.info(`[builder] fps low on "${current}" → capping auto quality at "${governor.cap}"`);
    }
  },
  setCaptureTier: (captureTier) => set({ captureTier }),
}));

/** The tier the live view renders with (ignores the thumbnail override). */
export const liveTierName = (s: QualityState): TierName => resolveTier(s.preference, s.detected, s.governor);
/** The tier the scene content renders with (thumbnail override wins). */
export const renderTierName = (s: QualityState): TierName => s.captureTier ?? liveTierName(s);

export function useRenderTier(): QualityTier {
  return TIERS[useQuality(renderTierName)];
}
export function useLiveTier(): QualityTier {
  return TIERS[useQuality(liveTierName)];
}

export const thumbnailTier = (): TierName => {
  const s = useQuality.getState();
  return captureTierFor(s.detected, liveTierName(s));
};

let detection: Promise<void> | null = null;

/**
 * Initialise the tier once per page: synchronous heuristic first (so the canvas can mount immediately), then
 * the detect-gpu benchmark refines it. detect-gpu fetches its benchmark JSON from unpkg by default; set
 * NEXT_PUBLIC_GPU_BENCHMARKS_URL to self-host it (copy node_modules/detect-gpu/dist/benchmarks). Offline / slow
 * / blocked fetches time out after 3 s and the heuristic stays.
 */
export function initQuality(): Promise<void> {
  if (detection) return detection;
  const hints = deviceHints();
  const heuristic = heuristicTier(hints);
  useQuality.setState({
    preference: readQualityPreference(),
    detected: combineDetections(null, heuristic, hints),
    detectedBy: "heuristic",
    governor: initialGovernor(now()),
  });
  detection = (async () => {
    try {
      const { getGPUTier } = await import("detect-gpu");
      // Self-hosted copy in public/gpu-benchmarks (refresh from node_modules/detect-gpu/dist/benchmarks on upgrade).
      const benchmarksURL = process.env.NEXT_PUBLIC_GPU_BENCHMARKS_URL || "/gpu-benchmarks";
      const result = await Promise.race([
        getGPUTier(benchmarksURL ? { benchmarksURL } : {}),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (!result) return;
      const bench = tierFromBenchmark(result);
      if (!bench) return;
      const detected = combineDetections(bench, heuristic, hints);
      if (detected !== useQuality.getState().detected) {
        useQuality.setState((s) => ({ detected, detectedBy: "benchmark", governor: { ...s.governor, changedAt: now() } }));
      } else useQuality.setState({ detectedBy: "benchmark" });
      if (process.env.NODE_ENV !== "production") {
        console.info(`[builder] GPU "${result.gpu ?? "?"}" benchmark tier ${result.tier} (${result.type}) → quality "${detected}"`);
      }
    } catch {
      /* offline / blocked CDN → keep the heuristic tier */
    }
  })();
  return detection;
}
