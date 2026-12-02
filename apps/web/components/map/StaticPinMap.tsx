"use client";

import { Marker } from "react-map-gl/maplibre";
import type { LatLng } from "@bloom/shared";
import { BaseMap } from "./BaseMap";
import { PinIcon } from "./PinMap";

/** Small, non-interactive map showing one drop-off pin (order tracking, admin order detail). */
export default function StaticPinMap({
  pin,
  label = "Drop-off location map",
  height = 200,
  zoom = 16,
}: {
  pin: LatLng;
  label?: string;
  height?: number;
  zoom?: number;
}) {
  return (
    <BaseMap
      label={label}
      height={height}
      interactive={false}
      initialViewState={{ latitude: pin.lat, longitude: pin.lng, zoom }}
      fallback={`Drop-off pin at ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}`}
    >
      <Marker longitude={pin.lng} latitude={pin.lat} anchor="bottom">
        <PinIcon size={32} />
      </Marker>
    </BaseMap>
  );
}
