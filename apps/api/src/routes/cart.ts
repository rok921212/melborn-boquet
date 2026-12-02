import { Router } from "express";
import { z } from "zod";
import { CartQuoteRequestSchema, inMelbourneBounds, YmdSchema, ymdToDbDate, type QuoteDto } from "@bloom/shared";
import { parseBody } from "../middleware/validate.js";
import { buildQuote } from "../services/cart.js";
import { prisma } from "../lib/prisma.js";
import { resolveZone } from "../services/geo.js";

export const cartRouter = Router();

/** Optional drop-off pin (Phase 9): the fee then comes from the pin's zone, like at checkout. */
const QuoteRequest = CartQuoteRequestSchema.extend({
  deliveryDate: YmdSchema.optional(),
  deliveryLat: z.number().optional(),
  deliveryLng: z.number().optional(),
}).superRefine((v, ctx) => {
  const hasLat = v.deliveryLat !== undefined;
  if (hasLat !== (v.deliveryLng !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["deliveryLat"], message: "Send both deliveryLat and deliveryLng" });
  } else if (hasLat && !inMelbourneBounds({ lat: v.deliveryLat!, lng: v.deliveryLng! })) {
    ctx.addIssue({ code: "custom", path: ["deliveryLat"], message: "That pin is outside the Melbourne delivery area" });
  }
});

/** Server-side price breakdown. Adds the peak-day surcharge when a delivery date is given. */
cartRouter.post("/cart/quote", async (req, res) => {
  const body = parseBody(QuoteRequest, req);
  let peakSurchargeCents = 0;
  if (body.deliveryDate) {
    const peak = await prisma.peakDay.findUnique({ where: { date: ymdToDbDate(body.deliveryDate) } });
    peakSurchargeCents = peak?.surchargeCents ?? 0;
  }
  const pin =
    body.deliveryLat !== undefined && body.deliveryLng !== undefined
      ? await resolveZone({ lat: body.deliveryLat, lng: body.deliveryLng, postcode: body.postcode })
      : null;
  const q = await buildQuote({
    ...(pin ? { zoneOverride: pin.zone } : {}),
    items: body.items,
    postcode: body.postcode,
    couponCode: body.couponCode || undefined,
    peakSurchargeCents,
  });
  const dto: QuoteDto = {
    lines: q.lines,
    subtotalCents: q.subtotalCents,
    deliveryFeeCents: q.deliveryFeeCents,
    discountCents: q.discountCents,
    totalCents: q.totalCents,
    gstCents: q.gstCents,
    delivery: q.delivery,
    coupon: q.coupon,
    issues: q.issues,
  };
  res.json(dto);
});
