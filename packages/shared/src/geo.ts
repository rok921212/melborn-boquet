import { z } from "zod";

/** Melbourne map defaults and pure geo helpers (no map/geo library dependencies). */

export const MELBOURNE_CENTER = { lat: -37.8136, lng: 144.9631 }; // CBD
/** [SW lng,lat], [NE lng,lat] */
export const MELBOURNE_BOUNDS: [[number, number], [number, number]] = [
  [144.3, -38.55],
  [145.75, -37.35],
];
/** The pin may move this far from the geocoded address before we ask the customer to confirm. */
export const MAX_PIN_DRIFT_METRES = 250;
/** Keyboard nudge step for the pin (~5 m). */
export const PIN_NUDGE_METRES = 5;

export interface LatLng {
  lat: number;
  lng: number;
}

export function inMelbourneBounds(p: LatLng): boolean {
  const [[w, s], [e, n]] = MELBOURNE_BOUNDS;
  return p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n;
}

export const LatLngSchema = z
  .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
  .refine(inMelbourneBounds, "That location is outside the Melbourne delivery area");

/** Great-circle distance in metres (haversine). */
export function distanceMetres(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Moves a point by metres north/east (small distances; for keyboard nudging). */
export function offsetMetres(p: LatLng, northM: number, eastM: number): LatLng {
  const dLat = northM / 111_320;
  const dLng = eastM / (111_320 * Math.cos((p.lat * Math.PI) / 180));
  return { lat: p.lat + dLat, lng: p.lng + dLng };
}

export const googleMapsDirectionsUrl = (p: LatLng) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
export const appleMapsUrl = (p: LatLng) => `https://maps.apple.com/?daddr=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

// ---------- GeoJSON (minimal types, WGS84 [lng, lat]) ----------
type Position = [number, number];
const PositionSchema = z.tuple([z.number(), z.number()]).rest(z.number());
const RingSchema = z.array(PositionSchema).min(4);

export const ZonePolygonSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Polygon"), coordinates: z.array(RingSchema).min(1) }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(RingSchema).min(1)).min(1) }),
]);
export type ZonePolygon =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

// ---------- API shapes ----------
export const CheckPointRequestSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  postcode: z.string().trim().regex(/^3\d{3}$/).optional(),
});

export interface PlaceSuggestionDto {
  placeId: string;
  primary: string; // "12 Smith St"
  secondary: string; // "Richmond VIC 3121"
}

export interface GeocodeDto {
  placeId: string;
  lat: number;
  lng: number;
  postcode: string | null;
  suburb: string | null;
  line1: string | null;
  formatted: string;
}

export type CheckPointDto =
  | { delivers: true; zoneId: string; name: string; feeCents: number; matchedBy: "polygon" | "postcode" }
  | { delivers: false; code: "NOT_DELIVERED" };

export interface ZoneFeatureProps {
  id: string;
  name: string;
  feeCents: number;
  colourHex: string;
}

export interface ZonesGeoJsonDto {
  type: "FeatureCollection";
  features: { type: "Feature"; id: string; properties: ZoneFeatureProps; geometry: ZonePolygon }[];
}

export interface DeliveryPinDto {
  orderId: string;
  orderNumber: number;
  status: string;
  lat: number;
  lng: number;
  slotId: string;
  slotLabel: string;
  zoneName: string | null;
  recipientName: string;
  addressLine1: string;
  suburb: string;
  pinAdjusted: boolean;
}
