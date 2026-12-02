import { Router } from "express";
import { z } from "zod";
import { PostcodeSchema } from "@bloom/shared";
import { prisma } from "../../lib/prisma.js";
import { notFound } from "../../lib/errors.js";
import { parseBody } from "../../middleware/validate.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AdminZonePolygonSchema, polygonFromPostcodes } from "../../services/geo.js";
import { Cents, crud, db, HexColour, HhMm, IdParam, invalid, YmdSchema } from "./crud.js";

export const adminDeliveryRouter = Router();

crud(adminDeliveryRouter, {
  path: "zones",
  model: prisma.deliveryZone,
  schema: z.object({
    name: z.string().trim().min(1).max(80),
    postcodes: z
      .array(PostcodeSchema)
      .max(500)
      .transform((p) => [...new Set(p)].sort()),
    feeCents: Cents,
    active: z.boolean().default(true),
    /** GeoJSON Polygon/MultiPolygon [lng, lat]; null = postcode-only zone. */
    polygon: AdminZonePolygonSchema.nullable().optional(),
    colourHex: HexColour.optional(),
  }),
  softDelete: true,
  orderBy: { feeCents: "asc" },
  // Prisma needs DbNull (not JS null) to clear a Json? column.
  toData: (d) => (d.polygon === null ? { ...d, polygon: Prisma.DbNull } : d),
});

/** Replaces the zone polygon with the merged ABS postal-area shapes of its postcodes. */
adminDeliveryRouter.post("/zones/import-postcodes", async (req, res) => {
  const { zoneId } = parseBody(z.object({ zoneId: IdParam }), req);
  const zone = await prisma.deliveryZone.findUnique({ where: { id: zoneId } });
  if (!zone) throw notFound("Zone");
  const polygon = await polygonFromPostcodes(zone.postcodes);
  const item = await db(prisma.deliveryZone.update({ where: { id: zoneId }, data: { polygon } }));
  res.json({ item });
});

crud(adminDeliveryRouter, {
  path: "slots",
  model: prisma.deliverySlot,
  schema: z.object({
    label: z.string().trim().min(1).max(60),
    startTime: HhMm,
    endTime: HhMm,
    capacity: z.number().int().min(0).max(10_000),
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .transform((d) => [...new Set(d)].sort()),
    active: z.boolean().default(true),
  }),
  softDelete: true,
  orderBy: { startTime: "asc" },
  validate: (s) => {
    if ((s.startTime as string) >= (s.endTime as string)) throw invalid("endTime must be after startTime", "endTime");
  },
});

crud(adminDeliveryRouter, {
  path: "blackouts",
  model: prisma.blackoutDate,
  schema: z.object({
    date: YmdSchema,
    reason: z.string().trim().max(200).nullable().optional(),
  }),
  dateFields: ["date"],
  orderBy: { date: "asc" },
});

crud(adminDeliveryRouter, {
  path: "peak-days",
  model: prisma.peakDay,
  schema: z.object({
    date: YmdSchema,
    name: z.string().trim().max(80).nullable().optional(),
    extraCapacity: z.number().int().min(0).max(10_000).default(0),
    surchargeCents: Cents.default(0),
  }),
  dateFields: ["date"],
  orderBy: { date: "asc" },
});
