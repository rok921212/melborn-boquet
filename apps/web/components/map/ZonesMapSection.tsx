"use client";

import { useEffect, useState } from "react";
import { formatAud, type ZonesGeoJsonDto } from "@bloom/shared";
import { api, errorMessage } from "@/lib/api";
import { LazyZonesMap } from "./lazy";

let cache: Promise<ZonesGeoJsonDto> | null = null;
/** GET /delivery/zones.geojson (public, cached for 5 min by the API; memoised per page load here). */
export function loadZones(): Promise<ZonesGeoJsonDto> {
  cache ??= api.get<ZonesGeoJsonDto>("/delivery/zones.geojson").catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}

/** Zone map + a plain list of the same zones (the accessible / no-WebGL equivalent). */
export function ZonesMapSection({ height = 380, showList = true }: { height?: number; showList?: boolean }) {
  const [data, setData] = useState<ZonesGeoJsonDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadZones()
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-sm text-stone-600">The delivery map couldn&apos;t be loaded ({error}). The postcode checker still works.</p>;
  if (!data) return <div className="animate-pulse rounded-xl bg-stone-100" style={{ height }} aria-hidden="true" />;
  if (data.features.length === 0) return <p className="text-sm text-stone-600">Use the postcode checker to see if we deliver to you.</p>;

  const zones = [...data.features].sort((a, b) => a.properties.feeCents - b.properties.feeCents);
  return (
    <div className="flex flex-col gap-3" data-testid="zones-map-section">
      <LazyZonesMap data={data} height={height} />
      {showList && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm" aria-label="Delivery zones and fees">
          {zones.map((f) => (
            <li key={f.id} className="ml-0! flex list-none! items-center gap-2">
              <span
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-black/10"
                style={{ background: f.properties.colourHex }}
                aria-hidden="true"
              />
              <span className="font-medium text-stone-900">{f.properties.name}</span>
              <span className="text-stone-600">— {formatAud(f.properties.feeCents)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
