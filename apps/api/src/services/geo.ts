import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { featureCollection, point } from "@turf/helpers";
import { union } from "@turf/union";
import { simplify } from "@turf/simplify";
import { MELBOURNE_BOUNDS, ZonePolygonSchema, type ZonePolygon, type ZonesGeoJsonDto } from "@bloom/shared";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/errors.js";
import { findZone } from "./delivery.js";
import type { DeliveryZone, Prisma } from "../generated/prisma/client.js";

type Db = Prisma.TransactionClient | typeof prisma;
/** GeoJSON types via turf's signatures (the `geojson` types package isn't a direct dependency). */
type TurfPolygon = Parameters<typeof booleanPointInPolygon>[1];
type TurfUnionInput = Parameters<typeof union>[0];

/** Parses a DB `polygon` JSON value; anything malformed is treated as "no polygon". */
export function zonePolygon(json: unknown): ZonePolygon | null {
  if (json == null) return null;
  const r = ZonePolygonSchema.safeParse(json);
  return r.success ? (r.data as ZonePolygon) : null;
}

type ZoneLike = Pick<DeliveryZone, "id" | "active" | "feeCents"> & { polygon: unknown };

/**
 * First active zone whose polygon contains the point (GeoJSON is [lng, lat]). A point exactly on a
 * border counts as inside. When polygons overlap, the cheapest zone wins (same rule as postcodes).
 */
export function findZoneForPoint<Z extends ZoneLike>(zones: Z[], lat: number, lng: number): Z | null {
  const p = point([lng, lat]);
  const sorted = [...zones].sort((a, b) => a.feeCents - b.feeCents || a.id.localeCompare(b.id));
  for (const z of sorted) {
    if (!z.active) continue;
    const poly = zonePolygon(z.polygon);
    if (poly && booleanPointInPolygon(p, poly as TurfPolygon)) return z;
  }
  return null;
}

export interface ZoneResolution {
  zone: DeliveryZone | null;
  matchedBy: "polygon" | "postcode" | null;
  /** The zone the typed postcode alone would give (v1 rule), for ZONE_MISMATCH detection. */
  postcodeZone: DeliveryZone | null;
}

/**
 * Zone for a drop-off pin:
 * 1. pin inside an active zone polygon → that zone;
 * 2. otherwise, if the postcode belongs to an active zone WITHOUT a polygon → that zone (v1 fallback);
 * 3. otherwise no zone (zones with a polygon are authoritative for their area).
 */
export async function resolveZone(
  input: { lat: number; lng: number; postcode?: string | null },
  db: Db = prisma,
): Promise<ZoneResolution> {
  const zones = await db.deliveryZone.findMany({ where: { active: true } });
  const postcodeZone = input.postcode ? await findZone(input.postcode, db) : null;

  const byPolygon = findZoneForPoint(zones, input.lat, input.lng);
  if (byPolygon) return { zone: byPolygon, matchedBy: "polygon", postcodeZone };

  if (input.postcode) {
    const fallback = zones
      .filter((z) => zonePolygon(z.polygon) === null && z.postcodes.includes(input.postcode!))
      .sort((a, b) => a.feeCents - b.feeCents)[0];
    if (fallback) return { zone: fallback, matchedBy: "postcode", postcodeZone };
  }
  return { zone: null, matchedBy: null, postcodeZone };
}

/** Public "Where we deliver" shapes: active zones that have a polygon. */
export async function zonesGeoJson(): Promise<ZonesGeoJsonDto> {
  const zones = await prisma.deliveryZone.findMany({ where: { active: true }, orderBy: { feeCents: "asc" } });
  const features: ZonesGeoJsonDto["features"] = [];
  for (const z of zones) {
    const geometry = zonePolygon(z.polygon);
    if (!geometry) continue;
    features.push({
      type: "Feature",
      id: z.id,
      properties: { id: z.id, name: z.name, feeCents: z.feeCents, colourHex: z.colourHex },
      geometry,
    });
  }
  return { type: "FeatureCollection", features };
}

// ---------------------------------------------------------------- Admin polygon validation

/** Loose box around MELBOURNE_BOUNDS: zone shapes may poke slightly past the map bounds. */
const SLACK_DEG = 0.5;
const MAX_VERTICES = 20_000;

function rings(p: ZonePolygon): [number, number][][] {
  const polys = p.type === "Polygon" ? [p.coordinates] : p.coordinates;
  return polys.flat() as [number, number][][];
}

/** ZonePolygonSchema + sanity checks: closed rings, ≥ 3 distinct points, coordinates near Melbourne. */
export const AdminZonePolygonSchema = ZonePolygonSchema.superRefine((value, ctx) => {
  const [[w, s], [e, n]] = MELBOURNE_BOUNDS;
  let vertices = 0;
  for (const ring of rings(value as ZonePolygon)) {
    vertices += ring.length;
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ctx.addIssue({ code: "custom", message: "Each ring must be closed (first point equals last point)" });
      return;
    }
    if (new Set(ring.slice(0, -1).map(([x, y]) => `${x},${y}`)).size < 3) {
      ctx.addIssue({ code: "custom", message: "Each ring needs at least 3 distinct points" });
      return;
    }
    for (const [lng, lat] of ring) {
      if (lng < w - SLACK_DEG || lng > e + SLACK_DEG || lat < s - SLACK_DEG || lat > n + SLACK_DEG) {
        ctx.addIssue({
          code: "custom",
          message: "Polygon coordinates must be [lng, lat] around Melbourne",
        });
        return;
      }
    }
  }
  if (vertices > MAX_VERTICES) ctx.addIssue({ code: "custom", message: `Too many points (max ${MAX_VERTICES})` });
});

// ---------------------------------------------------------------- ABS postal-area boundaries

/**
 * Written by `scripts/import-abs-poa.ts`. Resolved from the working directory, which is apps/api for
 * `pnpm dev`, `pnpm start` and the tests.
 */
export const POA_FILE = path.resolve(process.cwd(), "data", "poa-vic.geojson");

const PoaFileSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      properties: z.object({ postcode: z.string() }).loose(),
      geometry: ZonePolygonSchema,
    }),
  ),
});
type PoaFeature = z.infer<typeof PoaFileSchema>["features"][number];

let poaCache: { mtimeMs: number; byPostcode: Map<string, PoaFeature[]> } | null = null;

async function loadPoa(file = POA_FILE): Promise<Map<string, PoaFeature[]> | null> {
  const info = await stat(file).catch(() => null);
  if (!info) return null;
  if (poaCache && poaCache.mtimeMs === info.mtimeMs) return poaCache.byPostcode;
  const parsed = PoaFileSchema.safeParse(JSON.parse(await readFile(file, "utf8")));
  if (!parsed.success) return null;
  const byPostcode = new Map<string, PoaFeature[]>();
  for (const f of parsed.data.features) {
    const list = byPostcode.get(f.properties.postcode) ?? [];
    list.push(f);
    byPostcode.set(f.properties.postcode, list);
  }
  poaCache = { mtimeMs: info.mtimeMs, byPostcode };
  return byPostcode;
}

/** Simplification tolerance in degrees (~30 m): plenty for a delivery-area outline. */
const SIMPLIFY_TOLERANCE = 0.0003;
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** Merges the ABS postal-area shapes for `postcodes` into one simplified (Multi)Polygon. */
export async function polygonFromPostcodes(postcodes: string[], file = POA_FILE): Promise<ZonePolygon> {
  const poa = await loadPoa(file);
  if (!poa) {
    throw new HttpError(
      409,
      "NO_BOUNDARIES",
      "No postal-area boundaries are loaded. Run `pnpm --filter @bloom/api exec tsx scripts/import-abs-poa.ts <file>` first.",
    );
  }
  const shapes = postcodes.flatMap((pc) => poa.get(pc) ?? []);
  if (!shapes.length) {
    throw new HttpError(409, "NO_BOUNDARIES", "None of this zone's postcodes are in the loaded boundary file");
  }
  const fc = featureCollection(
    shapes.map((s) => ({ type: "Feature" as const, properties: {}, geometry: s.geometry })),
  ) as unknown as TurfUnionInput;
  const merged = shapes.length === 1 ? fc.features[0]! : union(fc);
  if (!merged) throw new HttpError(409, "NO_BOUNDARIES", "Could not merge the postal-area shapes");
  const simple = simplify(merged, { tolerance: SIMPLIFY_TOLERANCE, highQuality: false });
  const g = simple.geometry as ZonePolygon;
  const ring = (r: number[][]) => r.map(([x, y]) => [round(x!), round(y!)] as [number, number]);
  return g.type === "Polygon"
    ? { type: "Polygon", coordinates: g.coordinates.map(ring) }
    : { type: "MultiPolygon", coordinates: g.coordinates.map((p) => p.map(ring)) };
}
