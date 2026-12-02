"use client";

import dynamic from "next/dynamic";

const skeleton = (height: number) =>
  function Skeleton() {
    return <div className="animate-pulse rounded-xl bg-stone-100" style={{ height }} aria-hidden="true" />;
  };

export const LazyDeliveryRunMap = dynamic(() => import("./DeliveryRunMap"), { ssr: false, loading: skeleton(460) });
export const LazyZoneEditorMap = dynamic(() => import("./ZoneEditorMap"), { ssr: false, loading: skeleton(480) });
