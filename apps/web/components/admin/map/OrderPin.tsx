"use client";

import { useState } from "react";
import { appleMapsUrl, googleMapsDirectionsUrl, type OrderDto } from "@bloom/shared";
import { LazyStaticPinMap } from "@/components/map/lazy";
import { Btn } from "../ui";

/** Admin order detail: drop-off pin map, "adjusted" badge, copy coordinates, driver directions links. */
export function OrderPin({ order }: { order: OrderDto }) {
  const [copied, setCopied] = useState(false);
  if (order.deliveryLat === null || order.deliveryLng === null) {
    return <p className="text-xs text-stone-500">No drop-off pin — deliver to the typed address.</p>;
  }
  const p = { lat: order.deliveryLat, lng: order.deliveryLng };
  const coords = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(coords);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy the coordinates", coords);
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="admin-order-pin">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Drop-off pin</span>
        {order.pinAdjusted ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
            Pin adjusted by customer{order.pinDriftMetres !== null ? ` (≈ ${order.pinDriftMetres} m)` : ""}
          </span>
        ) : (
          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">At the geocoded address</span>
        )}
      </div>
      <div className="print:hidden">
        <LazyStaticPinMap pin={p} label={`Drop-off pin for order ${order.orderNumber}`} height={220} zoom={17} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">{coords}</code>
        <Btn onClick={copy} className="print:hidden">
          {copied ? "Copied" : "Copy coordinates"}
        </Btn>
        <a href={googleMapsDirectionsUrl(p)} target="_blank" rel="noopener noreferrer" className="text-rose-800 underline">
          Google Maps directions
        </a>
        <a href={appleMapsUrl(p)} target="_blank" rel="noopener noreferrer" className="text-rose-800 underline">
          Apple Maps
        </a>
      </div>
    </div>
  );
}
