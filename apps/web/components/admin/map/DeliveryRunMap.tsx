"use client";

import { useEffect, useRef } from "react";
import { Marker, Popup, type MapRef } from "react-map-gl/maplibre";
import type { DeliveryPinDto } from "@bloom/shared";
import { BaseMap, flyToPoint } from "@/components/map/BaseMap";
import { prefersReducedMotion } from "@/components/map/mapStyle";

/** All pins for a date, coloured by slot and numbered by order #. */
export default function DeliveryRunMap({
  pins,
  colourFor,
  selected,
  onSelect,
  height = 460,
}: {
  pins: DeliveryPinDto[];
  colourFor: (slotId: string) => string;
  selected: string | null;
  onSelect: (orderId: string | null) => void;
  height?: number;
}) {
  const mapRef = useRef<MapRef>(null);
  const boundsKey = pins.map((p) => p.orderId).join(",");

  // Fit all pins whenever the set changes (date / filters).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || pins.length === 0) return;
    if (pins.length === 1) return flyToPoint(map, pins[0]!, 15);
    const lngs = pins.map((p) => p.lng);
    const lats = pins.map((p) => p.lat);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 48, maxZoom: 15, duration: prefersReducedMotion() ? 0 : 600 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit only when the set of pins changes
  }, [boundsKey]);

  const sel = pins.find((p) => p.orderId === selected) ?? null;
  useEffect(() => {
    if (sel) flyToPoint(mapRef.current, sel);
  }, [sel]);

  return (
    <BaseMap
      ref={mapRef}
      label="Delivery run map"
      height={height}
      onLoad={() => {
        // First fit once the map exists (the effect above may have run before the map loaded).
        const map = mapRef.current;
        if (!map || pins.length < 2) return;
        const lngs = pins.map((p) => p.lng);
        const lats = pins.map((p) => p.lat);
        map.fitBounds(
          [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          ],
          { padding: 48, maxZoom: 15, duration: 0 },
        );
      }}
      initialViewState={pins.length === 1 ? { latitude: pins[0]!.lat, longitude: pins[0]!.lng, zoom: 15 } : undefined}
      fallback="The map isn't available here — use the list."
    >
      {pins.map((p) => (
        <Marker
          key={p.orderId}
          longitude={p.lng}
          latitude={p.lat}
          anchor="center"
          onClick={(e) => {
            e.originalEvent.stopPropagation();
            onSelect(p.orderId);
          }}
        >
          <button
            type="button"
            aria-label={`Order ${p.orderNumber}, ${p.slotLabel}, ${p.addressLine1}, ${p.suburb}`}
            className={`flex h-7 min-w-7 items-center justify-center rounded-full border-2 px-1 text-[11px] font-bold text-white shadow ${
              p.orderId === selected ? "scale-125 border-stone-900" : "border-white"
            }`}
            style={{ background: colourFor(p.slotId) }}
          >
            {p.orderNumber}
          </button>
        </Marker>
      ))}
      {sel && (
        <Popup longitude={sel.lng} latitude={sel.lat} anchor="bottom" offset={16} closeOnClick={false} onClose={() => onSelect(null)}>
          <p className="text-sm font-semibold">
            #{sel.orderNumber} · {sel.recipientName}
          </p>
          <p className="text-xs">
            {sel.addressLine1}, {sel.suburb}
          </p>
          <p className="text-xs text-stone-600">
            {sel.slotLabel}
            {sel.zoneName ? ` · ${sel.zoneName}` : ""}
            {sel.pinAdjusted ? " · pin adjusted" : ""}
          </p>
        </Popup>
      )}
    </BaseMap>
  );
}
