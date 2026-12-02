"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { forwardRef, useState, type CSSProperties, type ReactNode } from "react";
import Map, { NavigationControl, type MapProps, type MapRef } from "react-map-gl/maplibre";
import { MELBOURNE_CENTER, type LatLng } from "@bloom/shared";
import maplibregl from "./maplibre";
import { MAX_BOUNDS, prefersReducedMotion, useMapStyle, webglSupported } from "./mapStyle";

export interface BaseMapProps extends Omit<MapProps, "mapStyle" | "mapLib" | "style" | "maxBounds"> {
  /** Accessible name of the map region. */
  label: string;
  height?: number | string;
  className?: string;
  style?: CSSProperties;
  /** Shown instead of the map when WebGL is unavailable or the map fails to start. */
  fallback?: ReactNode;
  /** Show zoom buttons (default true for interactive maps). */
  navigation?: boolean;
  children?: ReactNode;
}

const mapLib = Promise.resolve(maplibregl);

/**
 * MapLibre map constrained to Melbourne. Uses NEXT_PUBLIC_MAP_STYLE_URL, or OpenStreetMap raster tiles in
 * development (with a small "dev map" note). Client-only: import it through `components/map/lazy`.
 */
export const BaseMap = forwardRef<MapRef, BaseMapProps>(function BaseMap(
  { label, height = 320, className = "", style, fallback, navigation, children, onError, initialViewState, interactive = true, ...rest },
  ref,
) {
  const { style: mapStyle, devMap } = useMapStyle();
  const [failed, setFailed] = useState(() => !webglSupported());

  if (failed) {
    return (
      <div
        role="note"
        className={`flex items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-50 p-4 text-center text-sm text-stone-600 ${className}`}
        style={{ minHeight: typeof height === "number" ? Math.min(height, 160) : 120 }}
        data-testid="map-unavailable"
      >
        {fallback ?? "The map isn't available on this device."}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={label}
      className={`relative overflow-hidden rounded-xl border border-stone-200 bg-stone-100 ${className}`}
      style={{ height, ...style }}
      data-testid="map"
    >
      <Map
        ref={ref}
        mapLib={mapLib}
        mapStyle={mapStyle}
        maxBounds={MAX_BOUNDS}
        minZoom={8}
        maxZoom={19}
        initialViewState={initialViewState ?? { latitude: MELBOURNE_CENTER.lat, longitude: MELBOURNE_CENTER.lng, zoom: 10 }}
        interactive={interactive}
        attributionControl={{ compact: true }}
        cooperativeGestures={false}
        dragRotate={false}
        pitchWithRotate={false}
        touchPitch={false}
        style={{ width: "100%", height: "100%" }}
        onError={(e) => {
          // A missing tile is not fatal; failing to create the WebGL context is.
          if (!e.target) setFailed(true);
          onError?.(e);
        }}
        {...rest}
      >
        {(navigation ?? interactive) && <NavigationControl position="top-right" showCompass={false} />}
        {children}
      </Map>
      {devMap && (
        <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
          dev map
        </span>
      )}
    </div>
  );
});

/** flyTo that respects prefers-reduced-motion (jumps instead of animating). */
export function flyToPoint(map: MapRef | null | undefined, p: LatLng, zoom?: number) {
  if (!map) return;
  const center: [number, number] = [p.lng, p.lat];
  if (prefersReducedMotion()) map.jumpTo({ center, zoom });
  else map.flyTo({ center, zoom, duration: 1200 });
}
