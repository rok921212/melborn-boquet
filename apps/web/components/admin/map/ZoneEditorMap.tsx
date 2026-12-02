"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSourceSpecification } from "maplibre-gl";
import { Layer, Source, type MapRef } from "react-map-gl/maplibre";
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode, type GeoJSONStoreFeatures, type HexColor } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { ZonePolygon, ZonesGeoJsonDto } from "@bloom/shared";
import { BaseMap } from "@/components/map/BaseMap";

export type EditorMode = "select" | "polygon";

const round = (n: number) => Math.round(n * 1e7) / 1e7; // terra-draw rejects > 9 decimals

/** ZonePolygon → terra-draw polygon features (a MultiPolygon becomes one feature per part). */
function toFeatures(poly: ZonePolygon | null): GeoJSONStoreFeatures[] {
  if (!poly) return [];
  const parts = poly.type === "Polygon" ? [poly.coordinates] : poly.coordinates;
  return parts.map((rings) => ({
    type: "Feature",
    properties: { mode: "polygon" },
    geometry: { type: "Polygon", coordinates: rings.map((ring) => ring.map(([lng, lat]) => [round(lng!), round(lat!)])) },
  })) as GeoJSONStoreFeatures[];
}

/** terra-draw snapshot → ZonePolygon (null when nothing is drawn). */
function fromSnapshot(features: GeoJSONStoreFeatures[]): ZonePolygon | null {
  const polys = features
    .filter((f) => f.geometry.type === "Polygon")
    .map((f) => f.geometry.coordinates as [number, number][][]);
  if (polys.length === 0) return null;
  if (polys.length === 1) return { type: "Polygon", coordinates: polys[0]! };
  return { type: "MultiPolygon", coordinates: polys };
}

/**
 * Polygon editor for one delivery zone (terra-draw): "polygon" mode draws a new part (click to add points,
 * click the first point / double-click to finish); "select" mode drags vertices, inserts midpoints and
 * deletes a selected point with Delete. Other zones are drawn faintly for context.
 */
export default function ZoneEditorMap({
  zoneKey,
  polygon,
  colourHex,
  mode,
  context,
  onChange,
  onInvalid,
  height = 480,
}: {
  /** Changes when a different zone (or a freshly saved/imported shape) should be loaded. */
  zoneKey: string;
  polygon: ZonePolygon | null;
  colourHex: string;
  mode: EditorMode;
  context: ZonesGeoJsonDto | null;
  onChange: (p: ZonePolygon | null) => void;
  onInvalid?: (count: number) => void;
  height?: number;
}) {
  const mapRef = useRef<MapRef>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const [ready, setReady] = useState(false);
  const onChangeRef = useRef(onChange);
  const latest = useRef({ polygon, onInvalid });
  useEffect(() => {
    onChangeRef.current = onChange;
    latest.current = { polygon, onInvalid };
  });

  const colour = (/^#[0-9a-f]{6}$/i.test(colourHex) ? colourHex : "#E8A0B4") as HexColor;

  function start() {
    const map = mapRef.current?.getMap();
    if (!map || drawRef.current) return;
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map }),
      modes: [
        new TerraDrawSelectMode({
          flags: {
            polygon: {
              feature: {
                draggable: true,
                coordinates: { draggable: true, midpoints: true, deletable: true },
              },
            },
          },
        }),
        new TerraDrawPolygonMode({ styles: { fillColor: colour, outlineColor: colour, fillOpacity: 0.3 } }),
      ],
    });
    draw.start();
    draw.on("change", () => onChangeRef.current(fromSnapshot(draw.getSnapshot())));
    drawRef.current = draw;
    setReady(true);
  }

  useEffect(
    () => () => {
      try {
        drawRef.current?.stop();
      } catch {
        // map already removed
      }
      drawRef.current = null;
    },
    [],
  );

  // Load the zone's saved shape when the zone changes.
  useEffect(() => {
    const draw = drawRef.current;
    if (!ready || !draw) return;
    draw.clear();
    const results = draw.addFeatures(toFeatures(latest.current.polygon));
    const invalid = results.filter((r) => !r.valid).length;
    latest.current.onInvalid?.(invalid);
    const parts = latest.current.polygon
      ? latest.current.polygon.type === "Polygon"
        ? [latest.current.polygon.coordinates]
        : latest.current.polygon.coordinates
      : [];
    const pts = parts.flatMap((rings) => rings[0] ?? []);
    if (pts.length) {
      const lngs = pts.map((p) => p[0]!);
      const lats = pts.map((p) => p[1]!);
      mapRef.current?.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 40, duration: 0 },
      );
    }
  }, [ready, zoneKey]);

  useEffect(() => {
    if (ready) drawRef.current?.setMode(mode);
  }, [ready, mode]);

  useEffect(() => {
    if (!ready) return;
    try {
      drawRef.current?.updateModeOptions<typeof TerraDrawPolygonMode>("polygon", {
        styles: { fillColor: colour, outlineColor: colour, fillOpacity: 0.3 },
      });
    } catch {
      // styling is cosmetic
    }
  }, [ready, colour]);

  return (
    <BaseMap
      ref={mapRef}
      label="Zone polygon editor"
      height={height}
      initialViewState={{ latitude: -37.84, longitude: 145.0, zoom: 10.5 }}
      doubleClickZoom={false}
      onLoad={start}
      fallback="The zone editor needs WebGL. Use “Import from postcodes” instead, or edit on another device."
    >
      {context && (
        <Source id="other-zones" type="geojson" data={context as unknown as GeoJSONSourceSpecification["data"]}>
          <Layer id="other-zones-fill" type="fill" paint={{ "fill-color": ["get", "colourHex"], "fill-opacity": 0.12 }} />
          <Layer
            id="other-zones-line"
            type="line"
            paint={{ "line-color": ["get", "colourHex"], "line-width": 1, "line-dasharray": [3, 2] }}
          />
        </Source>
      )}
    </BaseMap>
  );
}
