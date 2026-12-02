import type { StyleSpecification } from "maplibre-gl";
import { MELBOURNE_BOUNDS } from "@bloom/shared";

/** Production style (MapTiler / Stadia hosted vector tiles, domain-restricted key). */
export const MAP_STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() || "";

/** True when no provider is configured and we fall back to raw OpenStreetMap raster tiles (dev only). */
export const IS_DEV_MAP = !MAP_STYLE_URL;

/**
 * Dev fallback: OpenStreetMap's public raster tiles. Their tile usage policy forbids heavy/production
 * use, so production MUST set NEXT_PUBLIC_MAP_STYLE_URL to a real provider.
 */
export const DEV_MAP_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#f2efe9" } },
    { id: "osm", type: "raster", source: "osm" },
  ],
};

export function useMapStyle(): { style: string | StyleSpecification; devMap: boolean } {
  return IS_DEV_MAP ? { style: DEV_MAP_STYLE, devMap: true } : { style: MAP_STYLE_URL, devMap: false };
}

/** react-map-gl `maxBounds` format: [west, south, east, north]. */
export const MAX_BOUNDS: [number, number, number, number] = [
  MELBOURNE_BOUNDS[0][0],
  MELBOURNE_BOUNDS[0][1],
  MELBOURNE_BOUNDS[1][0],
  MELBOURNE_BOUNDS[1][1],
];

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** WebGL is required by MapLibre; headless browsers and some old devices don't have it. */
export function webglSupported(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Distinct, print-friendly colours for slot pins on the delivery-run map. */
export const SLOT_COLOURS = ["#be123c", "#1d4ed8", "#047857", "#b45309", "#7c3aed", "#0f766e"];
