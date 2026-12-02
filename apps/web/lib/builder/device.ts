/** Browser capability checks for choosing between the 3D and 2D builder. Call only in the browser. */

export interface DeviceSupport {
  webgl: boolean;
  /** Reasons the device looks too weak / prefers less motion (empty = fine). */
  weakReasons: string[];
}

export function detectWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return false;
    // Free the probe context right away; browsers cap the number of live contexts.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function detectDevice(): DeviceSupport {
  const weakReasons: string[] = [];
  if (typeof window === "undefined") return { webgl: false, weakReasons };
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) weakReasons.push("reduced motion is turned on");
  if (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2) weakReasons.push("this device has few CPU cores");
  if (nav.deviceMemory && nav.deviceMemory <= 2) weakReasons.push("this device has limited memory");
  return { webgl: detectWebGL(), weakReasons };
}

const VIEW_KEY = "bloom-builder-view";

export function readViewPreference(): "3d" | "2d" | null {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "3d" || v === "2d" ? v : null;
  } catch {
    return null;
  }
}

export function writeViewPreference(v: "3d" | "2d") {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    /* private mode — ignore */
  }
}
