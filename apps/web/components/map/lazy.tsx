"use client";

import dynamic from "next/dynamic";

/**
 * Client-only, code-split map components (MapLibre needs `window` + WebGL). `ssr: false` must live in a
 * client component, so every page/component imports maps from here.
 */
function MapSkeleton({ height = 320 }: { height?: number }) {
  return (
    <div
      className="animate-pulse rounded-xl border border-stone-200 bg-stone-100"
      style={{ height }}
      aria-hidden="true"
    />
  );
}

export const LazyPinMap = dynamic(() => import("./PinMap"), { ssr: false, loading: () => <MapSkeleton /> });
export const LazyStaticPinMap = dynamic(() => import("./StaticPinMap"), {
  ssr: false,
  loading: () => <MapSkeleton height={200} />,
});
export const LazyZonesMap = dynamic(() => import("./ZonesMap"), { ssr: false, loading: () => <MapSkeleton height={380} /> });
