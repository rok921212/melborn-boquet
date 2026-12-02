"use client";

import { useState } from "react";
import type { GeoJSONSourceSpecification } from "maplibre-gl";
import { Layer, Popup, Source } from "react-map-gl/maplibre";
import { formatAud, type ZoneFeatureProps, type ZonesGeoJsonDto } from "@bloom/shared";
import { BaseMap } from "./BaseMap";

interface Hover {
  lng: number;
  lat: number;
  zone: ZoneFeatureProps;
}

/** "Where we deliver": zone polygons shaded by colourHex, name + fee on hover (desktop) or tap (touch). */
export default function ZonesMap({ data, height = 380 }: { data: ZonesGeoJsonDto; height?: number }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [pinned, setPinned] = useState(false);

  const pick = (e: { lngLat: { lng: number; lat: number }; features?: { properties: unknown }[] }): Hover | null => {
    const props = e.features?.[0]?.properties as ZoneFeatureProps | undefined;
    if (!props) return null;
    return { lng: e.lngLat.lng, lat: e.lngLat.lat, zone: { ...props, feeCents: Number(props.feeCents) } };
  };

  return (
    <BaseMap
      label="Map of our delivery zones"
      height={height}
      initialViewState={{ latitude: -37.84, longitude: 145.0, zoom: 10.6 }}
      interactiveLayerIds={["zones-fill"]}
      onMouseMove={(e) => {
        if (pinned) return;
        setHover(pick(e));
      }}
      onMouseLeave={() => !pinned && setHover(null)}
      onClick={(e) => {
        const h = pick(e);
        setHover(h);
        setPinned(Boolean(h));
      }}
      fallback="The zone map isn't available on this device. See the list of zones below."
    >
      <Source id="zones" type="geojson" data={data as unknown as GeoJSONSourceSpecification["data"]}>
        <Layer id="zones-fill" type="fill" paint={{ "fill-color": ["get", "colourHex"], "fill-opacity": 0.35 }} />
        <Layer id="zones-outline" type="line" paint={{ "line-color": ["get", "colourHex"], "line-width": 2 }} />
      </Source>
      {hover && (
        <Popup
          longitude={hover.lng}
          latitude={hover.lat}
          closeButton={pinned}
          closeOnClick={false}
          onClose={() => {
            setHover(null);
            setPinned(false);
          }}
          anchor="bottom"
          offset={8}
        >
          <p className="text-sm font-semibold text-stone-900">{hover.zone.name}</p>
          <p className="text-xs text-stone-700">Delivery {formatAud(hover.zone.feeCents)}</p>
        </Popup>
      )}
    </BaseMap>
  );
}
