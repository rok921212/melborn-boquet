import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import {
  AvailabilityQuerySchema,
  CheckPointRequestSchema,
  daysBetweenYmd,
  inMelbourneBounds,
  PostcodeSchema,
  type CheckPointDto,
} from "@bloom/shared";
import { parseBody, parseQuery } from "../middleware/validate.js";
import { lookupLimiter } from "../middleware/rateLimit.js";
import { checkPostcode, getAvailability } from "../services/delivery.js";
import { resolveZone, zonesGeoJson } from "../services/geo.js";
import { geocodePlace, getGeocoder } from "../services/geocoder.js";
import { badRequest, notFound } from "../lib/errors.js";
import { env } from "../lib/env.js";

export const deliveryRouter = Router();

deliveryRouter.get("/delivery/check", lookupLimiter, async (req, res) => {
  const { postcode } = parseQuery(z.object({ postcode: PostcodeSchema }), req);
  res.json(await checkPostcode(postcode));
});

const MAX_RANGE_DAYS = 62;

deliveryRouter.get("/delivery/availability", lookupLimiter, async (req, res) => {
  const q = parseQuery(AvailabilityQuerySchema, req);
  if (q.from && q.to && (q.to < q.from || daysBetweenYmd(q.from, q.to) > MAX_RANGE_DAYS)) {
    throw badRequest(`"to" must be on or after "from" and at most ${MAX_RANGE_DAYS} days later`);
  }
  res.json(await getAvailability(q.postcode, q.from, q.to));
});

// ---------------------------------------------------------------- Phase 9: map & pin

/** Autocomplete/geocode cost money per call: tighter than the postcode checker. Same skip rules. */
const geoLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => env.NODE_ENV === "test" || (env.RATE_LIMIT_DISABLED === "true" && env.NODE_ENV !== "production"),
});

/** Client-generated Places session token (UUID-ish). */
const SessionToken = z.string().trim().regex(/^[A-Za-z0-9_-]{8,100}$/).optional();
const PlaceId = z.string().trim().min(1).max(300).regex(/^[A-Za-z0-9_:.-]+$/, "Invalid place id");

deliveryRouter.get("/delivery/autocomplete", geoLimiter, async (req, res) => {
  const { q, session } = parseQuery(z.object({ q: z.string().trim().min(3).max(200), session: SessionToken }), req);
  res.json({ suggestions: await getGeocoder().autocomplete(q, session) });
});

deliveryRouter.get("/delivery/geocode", geoLimiter, async (req, res) => {
  const { placeId, session } = parseQuery(z.object({ placeId: PlaceId, session: SessionToken }), req);
  const result = await geocodePlace(placeId, session);
  if (!result) throw notFound("Place");
  res.json(result);
});

deliveryRouter.post("/delivery/check-point", lookupLimiter, async (req, res) => {
  const body = parseBody(CheckPointRequestSchema, req);
  if (!inMelbourneBounds(body)) throw badRequest("That location is outside the Melbourne delivery area");
  const { zone, matchedBy } = await resolveZone(body);
  const dto: CheckPointDto =
    zone && matchedBy
      ? { delivers: true, zoneId: zone.id, name: zone.name, feeCents: zone.feeCents, matchedBy }
      : { delivers: false, code: "NOT_DELIVERED" };
  res.json(dto);
});

deliveryRouter.get("/delivery/zones.geojson", async (_req, res) => {
  res.set("Cache-Control", "public, max-age=300");
  res.json(await zonesGeoJson());
});
