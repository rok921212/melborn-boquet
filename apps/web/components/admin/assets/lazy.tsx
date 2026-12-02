"use client";

import dynamic from "next/dynamic";

/** three.js / R3F only load in the browser, and only when the 3D assets panel is opened. */
export const LazyFlowerAssetPreview = dynamic(() => import("./FlowerAssetPreview"), {
  ssr: false,
  loading: () => <div className="h-80 animate-pulse rounded-lg bg-stone-100" aria-hidden="true" />,
});
