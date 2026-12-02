"use client";

import { useEffect, useRef } from "react";
import { Marker, Source, Layer, type MapRef } from "react-map-gl/maplibre";
import { inMelbourneBounds, type LatLng } from "@bloom/shared";
import { BaseMap, flyToPoint } from "./BaseMap";

export interface PinMapProps {
  pin: LatLng;
  /** The geocoded address point (drawn as a small dot so the customer can see how far they moved). */
  address?: LatLng | null;
  onChange: (p: LatLng) => void;
  /** Arrow keys on the focused pin: metres north / east. */
  onNudge: (northM: number, eastM: number) => void;
  /** Accessible description of the pin's current position. */
  pinLabel: string;
  height?: number;
  fallback?: React.ReactNode;
}

export function PinIcon({ colour = "#be123c", size = 36 }: { colour?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="drop-shadow">
      <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z" fill={colour} stroke="#fff" strokeWidth="1.5" />
      <circle cx="12" cy="9" r="2.6" fill="#fff" />
    </svg>
  );
}

/** Draggable drop-off pin: drag it, tap/click the map to move it, or focus it and use the arrow keys. */
export default function PinMap({ pin, address, onChange, onNudge, pinLabel, height = 320, fallback }: PinMapProps) {
  const mapRef = useRef<MapRef>(null);
  const flownTo = useRef<string | null>(null);

  // Fly to a newly chosen address (not on every pin move).
  useEffect(() => {
    if (!address) return;
    const key = `${address.lat},${address.lng}`;
    if (flownTo.current === null) {
      flownTo.current = key; // first render already starts there
      return;
    }
    if (flownTo.current === key) return;
    flownTo.current = key;
    flyToPoint(mapRef.current, address, 17);
  }, [address]);

  const move = (p: LatLng) => {
    if (inMelbourneBounds(p)) onChange({ lat: p.lat, lng: p.lng });
  };

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 25 : 5;
    const d: Record<string, [number, number]> = {
      ArrowUp: [step, 0],
      ArrowDown: [-step, 0],
      ArrowLeft: [0, -step],
      ArrowRight: [0, step],
    };
    const v = d[e.key];
    if (!v) return;
    e.preventDefault();
    e.stopPropagation();
    onNudge(v[0], v[1]);
  }

  // Keep the pin in view when it is moved with the keyboard / nudge buttons.
  useEffect(() => {
    const map = mapRef.current;
    if (map && !map.getBounds().contains([pin.lng, pin.lat])) map.panTo([pin.lng, pin.lat], { duration: 0 });
  }, [pin.lat, pin.lng]);

  const line =
    address && (address.lat !== pin.lat || address.lng !== pin.lng)
      ? {
          type: "Feature" as const,
          properties: {},
          geometry: { type: "LineString" as const, coordinates: [[address.lng, address.lat], [pin.lng, pin.lat]] },
        }
      : null;

  return (
    <BaseMap
      ref={mapRef}
      label="Drop-off pin map"
      height={height}
      fallback={fallback}
      initialViewState={{ latitude: pin.lat, longitude: pin.lng, zoom: 17 }}
      onClick={(e) => move({ lat: e.lngLat.lat, lng: e.lngLat.lng })}
      keyboard={false}
      cursor="crosshair"
    >
      {line && (
        <Source id="pin-drift" type="geojson" data={line}>
          <Layer id="pin-drift-line" type="line" paint={{ "line-color": "#57534e", "line-width": 2, "line-dasharray": [2, 2] }} />
        </Source>
      )}
      {address && (
        <Marker longitude={address.lng} latitude={address.lat} anchor="center">
          <span className="block h-3 w-3 rounded-full border-2 border-white bg-stone-600 shadow" title="Address location" />
        </Marker>
      )}
      <Marker
        longitude={pin.lng}
        latitude={pin.lat}
        anchor="bottom"
        draggable
        onDragEnd={(e) => move({ lat: e.lngLat.lat, lng: e.lngLat.lng })}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={`Drop-off pin. ${pinLabel}. Use the arrow keys to move it 5 metres, Shift plus arrow for 25 metres.`}
          onKeyDown={onKeyDown}
          className="cursor-grab rounded-full outline-none focus-visible:ring-4 focus-visible:ring-rose-400 active:cursor-grabbing"
          data-testid="drop-pin"
        >
          <PinIcon />
        </div>
      </Marker>
    </BaseMap>
  );
}
