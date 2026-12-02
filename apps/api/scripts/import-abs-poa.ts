/**
 * Builds apps/api/data/poa-vic.geojson (Victorian postal-area outlines) for
 * POST /admin/zones/import-postcodes. Nothing is downloaded by this script.
 *
 * 1. Download the ABS "Postal Areas (POA) — ASGS Edition 3, 2021" digital boundary file
 *    (GDA2020 shapefile or GeoPackage) from
 *    https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3/jul2021-jun2026/access-and-downloads/digital-boundary-files
 * 2. Convert it to GeoJSON in WGS84 (EPSG:4326), keeping only VIC postcodes to make it small, e.g.
 *      ogr2ogr -f GeoJSON -t_srs EPSG:4326 -where "POA_CODE21 >= '3000' AND POA_CODE21 <= '3999'" \
 *        poa-vic-raw.geojson POA_2021_AUST_GDA2020.shp
 *    or with mapshaper:
 *      mapshaper POA_2021_AUST_GDA2020.shp -filter "POA_CODE21 >= '3000' && POA_CODE21 <= '3999'" \
 *        -simplify 10% -proj wgs84 -o format=geojson poa-vic-raw.geojson
 * 3. Run:  pnpm --filter @bloom/api exec tsx scripts/import-abs-poa.ts path/to/poa-vic-raw.geojson
 *
 * Output: features { properties: { postcode }, geometry: Polygon | MultiPolygon }, simplified (~30 m)
 * with 5-decimal coordinates. Commit the output file; it is public data.
 *
 * Attribution: Source: Australian Bureau of Statistics, Postal Areas (ASGS Edition 3), 2021,
 * licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Show this on the
 * "Where we deliver" map attribution if zone shapes come from this file.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { simplify } from "@turf/simplify";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "poa-vic.geojson");
const TOLERANCE = 0.0003; // degrees (~30 m)
const CODE_FIELDS = ["POA_CODE21", "POA_CODE_2021", "POA_CODE", "POA_CODE16", "postcode"];

type Geometry = { type: string; coordinates: unknown };
type Feature = { type: "Feature"; properties: Record<string, unknown> | null; geometry: Geometry | null };

const round = (v: unknown): unknown =>
  typeof v === "number" ? Math.round(v * 1e5) / 1e5 : Array.isArray(v) ? v.map(round) : v;

async function main() {
  const input = process.argv[2];
  if (!input) {
    console.error("Usage: tsx scripts/import-abs-poa.ts <POA GeoJSON in WGS84>");
    process.exit(1);
  }
  const raw = JSON.parse(await readFile(input, "utf8")) as { type?: string; features?: Feature[] };
  if (raw.type !== "FeatureCollection" || !Array.isArray(raw.features)) {
    throw new Error("Input must be a GeoJSON FeatureCollection");
  }

  const out: Feature[] = [];
  for (const f of raw.features) {
    const props = f.properties ?? {};
    const code = CODE_FIELDS.map((k) => props[k]).find((v) => v != null);
    const postcode = String(code ?? "").padStart(4, "0");
    if (!/^3\d{3}$/.test(postcode) || !f.geometry) continue;
    if (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon") continue;
    // Sanity: WGS84 longitudes for Victoria are ~141–150. Projected input (metres) is rejected.
    const first = JSON.stringify(f.geometry.coordinates).match(/-?\d+(\.\d+)?/)?.[0];
    if (first && (Number(first) < 140 || Number(first) > 151)) {
      throw new Error("Coordinates don't look like WGS84 [lng, lat]. Re-project with -t_srs EPSG:4326 / -proj wgs84.");
    }
    const simple = simplify(f as never, { tolerance: TOLERANCE, highQuality: false }) as unknown as Feature;
    out.push({
      type: "Feature",
      properties: { postcode },
      geometry: { type: simple.geometry!.type, coordinates: round(simple.geometry!.coordinates) },
    });
  }
  out.sort((a, b) => String(a.properties!.postcode).localeCompare(String(b.properties!.postcode)));

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(
    OUT,
    JSON.stringify({
      type: "FeatureCollection",
      attribution: "Source: Australian Bureau of Statistics, Postal Areas (ASGS Ed. 3) 2021, CC BY 4.0",
      features: out,
    }),
  );
  console.log(`Wrote ${out.length} VIC postal areas to ${OUT}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
