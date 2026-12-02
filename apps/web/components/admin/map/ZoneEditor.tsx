"use client";

import { useState } from "react";
import { formatAud, type ZonePolygon, type ZonesGeoJsonDto } from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useApiData } from "../hooks";
import { Btn, Card, ErrorBox, inputCls, labelCls, Loading, Notice } from "../ui";
import { LazyZoneEditorMap } from "./lazy";
import type { EditorMode } from "./ZoneEditorMap";

export interface ZoneItem {
  id: string;
  name: string;
  postcodes: string[];
  feeCents: number;
  active: boolean;
  polygon?: ZonePolygon | null;
  colourHex?: string;
}

const DEFAULT_COLOUR = "#E8A0B4";

/** Admin → Delivery → zones: draw/edit each zone's polygon and shading colour. */
export function ZoneEditor({ onSaved }: { onSaved?: () => void }) {
  const { data, error, loading, setData } = useApiData<{ items: ZoneItem[] }>("/admin/zones");
  const [zoneId, setZoneId] = useState("");
  const [draft, setDraft] = useState<{ polygon: ZonePolygon | null; colourHex: string } | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [mode, setMode] = useState<EditorMode>("select");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [invalid, setInvalid] = useState(0);

  if (loading && !data) return <Loading />;
  const zones = data?.items ?? [];
  const zone = zones.find((z) => z.id === zoneId) ?? zones[0] ?? null;
  if (!zone) return error ? <ErrorBox error={error} /> : null;

  const polygon = draft ? draft.polygon : (zone.polygon ?? null);
  const colourHex = draft ? draft.colourHex : (zone.colourHex ?? DEFAULT_COLOUR);
  const dirty = draft !== null;
  const parts = polygon ? (polygon.type === "Polygon" ? 1 : polygon.coordinates.length) : 0;

  const context: ZonesGeoJsonDto = {
    type: "FeatureCollection",
    features: zones
      .filter((z) => z.id !== zone.id && z.active && z.polygon)
      .map((z) => ({
        type: "Feature",
        id: z.id,
        properties: { id: z.id, name: z.name, feeCents: z.feeCents, colourHex: z.colourHex ?? DEFAULT_COLOUR },
        geometry: z.polygon!,
      })),
  };

  function replaceItem(item: ZoneItem) {
    setData({ items: zones.map((z) => (z.id === item.id ? item : z)) });
    setDraft(null);
    setLoadKey((k) => k + 1);
    onSaved?.();
  }

  async function save(body: { polygon?: ZonePolygon | null; colourHex?: string }, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      const { item } = await api.patch<{ item: ZoneItem }>(`/admin/zones/${zone!.id}`, body);
      replaceItem(item);
      setMessage({ ok: true, text: done });
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function importPostcodes() {
    if (zone!.polygon && !window.confirm(`Replace ${zone!.name}'s current shape with the merged postcode boundaries?`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const { item } = await api.post<{ item: ZoneItem }>("/admin/zones/import-postcodes", { zoneId: zone!.id });
      replaceItem(item);
      setMessage({ ok: true, text: `Imported the postcode boundaries for ${zone!.postcodes.length} postcodes.` });
    } catch (e) {
      setMessage({
        ok: false,
        text:
          e instanceof ApiError && e.code === "NO_BOUNDARIES"
            ? "No postcode boundaries are loaded yet. Run the ABS Postal Areas (POA) import script on the API server (see the API README / DEPLOYMENT.md), then try again — or draw the zone by hand."
            : errorMessage(e),
      });
    } finally {
      setBusy(false);
    }
  }

  function pickZone(id: string) {
    if (dirty && !window.confirm("Discard unsaved changes to this zone's shape?")) return;
    setZoneId(id);
    setDraft(null);
    setMessage(null);
    setLoadKey((k) => k + 1);
  }

  return (
    <Card title="Zone map" className="mt-4">
      <p className="mb-3 text-sm text-stone-600">
        A zone with a shape is matched by the customer&apos;s drop-off pin; a zone without one falls back to its postcode list.
      </p>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="zone-edit-pick" className={labelCls}>
            Zone
          </label>
          <select id="zone-edit-pick" className={inputCls} value={zone.id} onChange={(e) => pickZone(e.target.value)}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name} ({formatAud(z.feeCents)}){z.polygon ? "" : " — no shape"}
                {z.active ? "" : " — inactive"}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="zone-edit-colour" className={labelCls}>
            Colour
          </label>
          <input
            id="zone-edit-colour"
            type="color"
            className="h-8 w-14 cursor-pointer rounded border border-stone-300"
            value={colourHex}
            onChange={(e) => setDraft({ polygon, colourHex: e.target.value.toUpperCase() })}
          />
        </div>
        <div role="group" aria-label="Editing mode" className="flex gap-1">
          <Btn variant={mode === "select" ? "primary" : "secondary"} aria-pressed={mode === "select"} onClick={() => setMode("select")}>
            Edit shape
          </Btn>
          <Btn variant={mode === "polygon" ? "primary" : "secondary"} aria-pressed={mode === "polygon"} onClick={() => setMode("polygon")}>
            Draw area
          </Btn>
        </div>
      </div>

      <LazyZoneEditorMap
        zoneKey={`${zone.id}:${loadKey}`}
        polygon={polygon}
        colourHex={colourHex}
        mode={mode}
        context={context}
        onChange={(p) => setDraft((d) => ({ polygon: p, colourHex: d?.colourHex ?? colourHex }))}
        onInvalid={setInvalid}
      />
      <p className="mt-2 text-xs text-stone-500">
        <strong>Draw area:</strong> click to add corners, click the first corner to finish. <strong>Edit shape:</strong> click a
        shape, then drag corners or the midpoints between them; select a corner and press Delete to remove it.{" "}
        {parts > 0 ? `${parts} part${parts === 1 ? "" : "s"}.` : "No shape yet."}
        {invalid > 0 ? ` ${invalid} saved part(s) couldn't be edited (invalid geometry) and will be dropped on save.` : ""}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Btn variant="primary" disabled={busy || !dirty} onClick={() => save({ polygon, colourHex }, `Saved ${zone.name}`)}>
          Save shape &amp; colour
        </Btn>
        <Btn
          disabled={busy || !dirty}
          onClick={() => {
            setDraft(null);
            setLoadKey((k) => k + 1);
          }}
        >
          Discard changes
        </Btn>
        <Btn
          variant="danger"
          disabled={busy || (!zone.polygon && !polygon)}
          onClick={() =>
            window.confirm(`Remove ${zone.name}'s shape? It will fall back to matching by postcode.`) &&
            void save({ polygon: null }, `Cleared ${zone.name}'s shape`)
          }
        >
          Clear polygon
        </Btn>
        <Btn disabled={busy || zone.postcodes.length === 0} onClick={() => void importPostcodes()}>
          Import from postcodes
        </Btn>
      </div>
      <div className="mt-3">{message ? message.ok ? <Notice>{message.text}</Notice> : <ErrorBox error={message.text} /> : null}</div>
    </Card>
  );
}
