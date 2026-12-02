import { createHash } from "node:crypto";
import { MELBOURNE_CENTER, offsetMetres, type GeocodeDto, type PlaceSuggestionDto } from "@bloom/shared";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";

/**
 * Address autocomplete + geocoding behind one small interface.
 * - `PLACES_API_KEY` set → Google Places API (New), called server-side (the key never reaches the browser).
 * - Otherwise → a deterministic mock with Melbourne suburbs, so dev/CI/E2E work offline (refused in production).
 */
export interface Geocoder {
  readonly name: "google" | "mock";
  autocomplete(q: string, session?: string): Promise<PlaceSuggestionDto[]>;
  /** null when the place id is unknown. */
  geocode(placeId: string, session?: string): Promise<GeocodeDto | null>;
}

const MAX_SUGGESTIONS = 5;

// ---------------------------------------------------------------- Google Places API (New)

const PLACES_BASE = "https://places.googleapis.com/v1";
/** Places API (New) caps a circle bias at 50 km; centred on the CBD that covers metro Melbourne. */
const BIAS_RADIUS_M = 50_000;
const TIMEOUT_MS = 5_000;

interface GoogleAddressComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}

export function parseGooglePlace(placeId: string, body: unknown): GeocodeDto | null {
  const b = body as {
    location?: { latitude?: number; longitude?: number };
    formattedAddress?: string;
    addressComponents?: GoogleAddressComponent[];
  };
  const lat = b.location?.latitude;
  const lng = b.location?.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  const comps = b.addressComponents ?? [];
  const get = (type: string, short = false) => {
    const c = comps.find((x) => x.types?.includes(type));
    return (short ? c?.shortText : c?.longText) ?? c?.longText ?? null;
  };
  const number = get("street_number");
  const route = get("route", true);
  const sub = get("subpremise");
  const streetNo = number ? (sub ? `${sub}/${number}` : number) : null;
  const line1 = route ? [streetNo, route].filter(Boolean).join(" ") : null;
  return {
    placeId,
    lat,
    lng,
    postcode: get("postal_code"),
    suburb: get("locality") ?? get("sublocality") ?? get("postal_town"),
    line1,
    formatted: b.formattedAddress ?? [line1, get("locality")].filter(Boolean).join(", "),
  };
}

class GooglePlacesGeocoder implements Geocoder {
  readonly name = "google" as const;
  constructor(private readonly key: string) {}

  private async call(url: string, init: RequestInit & { fieldMask: string }): Promise<Response> {
    const { fieldMask, ...rest } = init;
    try {
      return await fetch(url, {
        ...rest,
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": this.key, "X-Goog-FieldMask": fieldMask },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      // Never log the request (it carries the key in a header); the error message is enough.
      logger.warn({ err: (err as Error).message }, "Places API request failed");
      throw new HttpError(502, "GEOCODER_UNAVAILABLE", "Address lookup is unavailable right now");
    }
  }

  async autocomplete(q: string, session?: string): Promise<PlaceSuggestionDto[]> {
    const res = await this.call(`${PLACES_BASE}/places:autocomplete`, {
      method: "POST",
      fieldMask:
        "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat",
      body: JSON.stringify({
        input: q,
        includedRegionCodes: ["au"],
        locationBias: {
          circle: { center: { latitude: MELBOURNE_CENTER.lat, longitude: MELBOURNE_CENTER.lng }, radius: BIAS_RADIUS_M },
        },
        languageCode: "en-AU",
        ...(session ? { sessionToken: session } : {}),
      }),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, "Places autocomplete error");
      throw new HttpError(502, "GEOCODER_UNAVAILABLE", "Address lookup is unavailable right now");
    }
    const body = (await res.json()) as {
      suggestions?: {
        placePrediction?: {
          placeId?: string;
          text?: { text?: string };
          structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
        };
      }[];
    };
    const out: PlaceSuggestionDto[] = [];
    for (const s of body.suggestions ?? []) {
      const p = s.placePrediction;
      if (!p?.placeId) continue;
      out.push({
        placeId: p.placeId,
        primary: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
        secondary: p.structuredFormat?.secondaryText?.text ?? "",
      });
    }
    return out.slice(0, MAX_SUGGESTIONS);
  }

  async geocode(placeId: string, session?: string): Promise<GeocodeDto | null> {
    const qs = session ? `?sessionToken=${encodeURIComponent(session)}` : "";
    const res = await this.call(`${PLACES_BASE}/places/${encodeURIComponent(placeId)}${qs}`, {
      method: "GET",
      fieldMask: "location,addressComponents,formattedAddress",
    });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) {
      logger.warn({ status: res.status }, "Places details error");
      throw new HttpError(502, "GEOCODER_UNAVAILABLE", "Address lookup is unavailable right now");
    }
    return parseGooglePlace(placeId, await res.json());
  }
}

// ---------------------------------------------------------------- Mock (dev / tests / E2E)

/** Approximate suburb centroids. Covers the seeded zones plus a few places we don't deliver to. */
export const MOCK_SUBURBS: { name: string; postcode: string; lat: number; lng: number }[] = [
  // CBD & Inner City
  { name: "Melbourne", postcode: "3000", lat: -37.8136, lng: 144.9631 },
  { name: "East Melbourne", postcode: "3002", lat: -37.8125, lng: 144.9854 },
  { name: "West Melbourne", postcode: "3003", lat: -37.8075, lng: 144.942 },
  { name: "Southbank", postcode: "3006", lat: -37.8233, lng: 144.9644 },
  { name: "Docklands", postcode: "3008", lat: -37.817, lng: 144.946 },
  { name: "North Melbourne", postcode: "3051", lat: -37.799, lng: 144.946 },
  { name: "Carlton", postcode: "3053", lat: -37.8, lng: 144.967 },
  { name: "Carlton North", postcode: "3054", lat: -37.785, lng: 144.972 },
  { name: "Fitzroy", postcode: "3065", lat: -37.799, lng: 144.978 },
  { name: "Collingwood", postcode: "3066", lat: -37.802, lng: 144.987 },
  { name: "Abbotsford", postcode: "3067", lat: -37.804, lng: 144.999 },
  { name: "Richmond", postcode: "3121", lat: -37.823, lng: 144.998 },
  { name: "South Yarra", postcode: "3141", lat: -37.839, lng: 144.992 },
  // Inner East
  { name: "Kew", postcode: "3101", lat: -37.806, lng: 145.031 },
  { name: "Kew East", postcode: "3102", lat: -37.797, lng: 145.051 },
  { name: "Balwyn", postcode: "3103", lat: -37.81, lng: 145.082 },
  { name: "Balwyn North", postcode: "3104", lat: -37.792, lng: 145.07 },
  { name: "Hawthorn", postcode: "3122", lat: -37.822, lng: 145.035 },
  { name: "Hawthorn East", postcode: "3123", lat: -37.83, lng: 145.05 },
  { name: "Camberwell", postcode: "3124", lat: -37.838, lng: 145.07 },
  { name: "Canterbury", postcode: "3126", lat: -37.824, lng: 145.08 },
  { name: "Surrey Hills", postcode: "3127", lat: -37.828, lng: 145.1 },
  { name: "Toorak", postcode: "3142", lat: -37.841, lng: 145.014 },
  { name: "Armadale", postcode: "3143", lat: -37.855, lng: 145.02 },
  { name: "Malvern", postcode: "3144", lat: -37.858, lng: 145.03 },
  { name: "Glen Iris", postcode: "3146", lat: -37.858, lng: 145.065 },
  // Bayside & South
  { name: "Prahran", postcode: "3181", lat: -37.851, lng: 144.993 },
  { name: "Windsor", postcode: "3181", lat: -37.856, lng: 144.992 },
  { name: "St Kilda", postcode: "3182", lat: -37.867, lng: 144.98 },
  { name: "Balaclava", postcode: "3183", lat: -37.869, lng: 144.994 },
  { name: "Elwood", postcode: "3184", lat: -37.882, lng: 144.985 },
  { name: "Elsternwick", postcode: "3185", lat: -37.884, lng: 145.001 },
  { name: "Brighton", postcode: "3186", lat: -37.906, lng: 144.999 },
  { name: "Brighton East", postcode: "3187", lat: -37.915, lng: 145.023 },
  { name: "Hampton", postcode: "3188", lat: -37.938, lng: 145.0 },
  { name: "Bentleigh", postcode: "3204", lat: -37.918, lng: 145.036 },
  { name: "South Melbourne", postcode: "3205", lat: -37.833, lng: 144.958 },
  { name: "Albert Park", postcode: "3206", lat: -37.841, lng: 144.955 },
  { name: "Port Melbourne", postcode: "3207", lat: -37.838, lng: 144.94 },
  // Outside every seeded zone
  { name: "Footscray", postcode: "3011", lat: -37.8, lng: 144.9 },
  { name: "Brunswick", postcode: "3056", lat: -37.766, lng: 144.96 },
  { name: "Northcote", postcode: "3070", lat: -37.77, lng: 145.0 },
  { name: "Box Hill", postcode: "3128", lat: -37.819, lng: 145.122 },
  { name: "Caulfield", postcode: "3162", lat: -37.877, lng: 145.023 },
  { name: "Dandenong", postcode: "3175", lat: -37.987, lng: 145.215 },
  { name: "Frankston", postcode: "3199", lat: -38.144, lng: 145.126 },
  { name: "Werribee", postcode: "3030", lat: -37.9, lng: 144.664 },
  { name: "Geelong", postcode: "3220", lat: -38.1499, lng: 144.3617 },
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const bySlug = new Map(MOCK_SUBURBS.map((s) => [slug(s.name), s]));
/** Longest names first so "Carlton North" wins over "Carlton". */
const longestFirst = [...MOCK_SUBURBS].sort((a, b) => b.name.length - a.name.length);

/** Street part of a mock placeId: "12-smith-st", or "_" for the suburb itself. */
const SUBURB_ONLY = "_";

/** Deterministic point within ~250 m of the suburb centroid for a street key. */
export function mockPoint(suburb: { lat: number; lng: number }, streetKey: string) {
  if (streetKey === SUBURB_ONLY) return { lat: suburb.lat, lng: suburb.lng };
  const h = createHash("sha256").update(streetKey).digest();
  const angle = (h.readUInt16BE(0) / 65_536) * 2 * Math.PI;
  const radius = 40 + (h.readUInt16BE(2) / 65_536) * 210;
  const p = offsetMetres(suburb, Math.cos(angle) * radius, Math.sin(angle) * radius);
  return { lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 };
}

class MockGeocoder implements Geocoder {
  readonly name = "mock" as const;

  async autocomplete(q: string): Promise<PlaceSuggestionDto[]> {
    let text = ` ${q.toLowerCase().replace(/[,]/g, " ").replace(/\s+/g, " ").trim()} `;
    const postcode = /\b(3\d{3})\b/.exec(text)?.[1];
    text = text.replace(/\b3\d{3}\b/g, " ").replace(/\b(vic|victoria|australia)\b/g, " ");

    let suburbs: typeof MOCK_SUBURBS = [];
    let street = "";
    // 1. A full suburb name in the query: "12 Smith St Richmond".
    const full = longestFirst.find((s) => text.includes(` ${s.name.toLowerCase()} `));
    if (full) {
      suburbs = [full];
      street = text.replace(` ${full.name.toLowerCase()} `, " ");
    } else {
      // 2. The last word(s) start a suburb name: "12 Smith St Rich".
      const words = text.trim().split(" ").filter(Boolean);
      for (const n of [2, 1]) {
        if (words.length < n) continue;
        const tail = words.slice(-n).join(" ");
        const hits = MOCK_SUBURBS.filter((s) => s.name.toLowerCase().startsWith(tail));
        if (hits.length && (n === 2 || tail.length >= 3) && !/^\d+$/.test(tail)) {
          suburbs = hits;
          street = words.slice(0, -n).join(" ");
          break;
        }
      }
      // 3. A postcode alone narrows it down; otherwise offer the inner-city suburbs.
      if (!suburbs.length) {
        street = text;
        suburbs = postcode ? MOCK_SUBURBS.filter((s) => s.postcode === postcode) : MOCK_SUBURBS.slice(0, MAX_SUGGESTIONS);
      }
    }
    if (postcode) suburbs = suburbs.filter((s) => s.postcode === postcode);
    street = street.replace(/\s+/g, " ").trim();
    const streetKey = slug(street) || SUBURB_ONLY;

    return suburbs.slice(0, MAX_SUGGESTIONS).map((s) => ({
      placeId: `mock:${slug(s.name)}:${streetKey}`,
      primary: streetKey === SUBURB_ONLY ? s.name : titleCase(street),
      secondary: `${s.name} VIC ${s.postcode}`,
    }));
  }

  async geocode(placeId: string): Promise<GeocodeDto | null> {
    const m = /^mock:([a-z0-9-]+):([a-z0-9-]+|_)$/.exec(placeId);
    const suburb = m ? bySlug.get(m[1]!) : undefined;
    if (!m || !suburb) return null;
    const streetKey = m[2]!;
    const line1 = streetKey === SUBURB_ONLY ? null : titleCase(streetKey.replace(/-/g, " "));
    const { lat, lng } = mockPoint(suburb, streetKey);
    return {
      placeId,
      lat,
      lng,
      postcode: suburb.postcode,
      suburb: suburb.name,
      line1,
      formatted: `${line1 ? `${line1}, ` : ""}${suburb.name} VIC ${suburb.postcode}, Australia`,
    };
  }
}

// ---------------------------------------------------------------- Selection + cache

let instance: Geocoder | null = null;

export function getGeocoder(): Geocoder {
  if (instance) return instance;
  if (env.PLACES_API_KEY) instance = new GooglePlacesGeocoder(env.PLACES_API_KEY);
  else if (env.NODE_ENV !== "production") instance = new MockGeocoder();
  else throw new HttpError(503, "GEOCODER_UNAVAILABLE", "Address lookup is not configured");
  return instance;
}

/** Tests can swap the provider. */
export function setGeocoderForTests(g: Geocoder | null): void {
  instance = g;
}

const DAY_MS = 86_400_000;

/** Geocodes a place id, using GeocodeCache (TTL GEOCODE_CACHE_TTL_DAYS). null when unknown. */
export async function geocodePlace(placeId: string, session?: string): Promise<GeocodeDto | null> {
  const ttlMs = env.GEOCODE_CACHE_TTL_DAYS * DAY_MS;
  const cached = await prisma.geocodeCache.findUnique({ where: { placeId } });
  if (cached && Date.now() - cached.createdAt.getTime() < ttlMs) return cached.data as unknown as GeocodeDto;

  const result = await getGeocoder().geocode(placeId, session);
  if (!result) return null;
  if (ttlMs > 0) {
    const data = result as unknown as object;
    await prisma.geocodeCache
      .upsert({ where: { placeId }, create: { placeId, data }, update: { data, createdAt: new Date() } })
      .catch((err: unknown) => logger.warn({ err: (err as Error).message }, "Could not cache geocode result"));
  }
  return result;
}
