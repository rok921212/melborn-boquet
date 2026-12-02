import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import Stripe from "stripe";
import { addDaysYmd, ymdToDbDate, type AvailabilityDto, type BuilderCatalogueDto, type Design } from "@bloom/shared";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { businessNow } from "./lib/time.js";
import { LOCAL_UPLOAD_DIR } from "./lib/storage.js";

// Runs against the seeded database in DATABASE_URL, in dev payment mode (see vitest.config.ts).
const app = createApp();
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET!;
const POSTCODE = "3121";

const created = { orders: [] as string[], designs: [] as string[], slots: [] as string[], peaks: [] as string[], events: [] as string[], files: [] as string[] };
const flowerStock = new Map<string, number>();
const addonStock = new Map<string, number | null>();

let catalogue: BuilderCatalogueDto;
let validDesign: Design;

/** Fills every slot of the first template with a flower it accepts. */
function buildDesign(cat: BuilderCatalogueDto): Design {
  const t = cat.templates[0]!;
  return {
    version: 1,
    templateId: t.id,
    wrapId: cat.wraps[0]!.id,
    ribbonId: cat.ribbons[0]!.id,
    placements: t.slots.slice(0, t.minStems).map((s) => {
      const f = cat.flowers.find((x) => x.inStock && s.accepts.includes(x.sizeClass))!;
      return { slotId: s.id, flowerVariantId: f.id, twist: 0 };
    }),
  };
}

async function availability(from?: string): Promise<AvailabilityDto> {
  const q = from ? `&from=${from}&to=${addDaysYmd(from, 20)}` : "";
  const res = await request(app).get(`/v1/delivery/availability?postcode=${POSTCODE}${q}`);
  expect(res.status).toBe(200);
  return res.body;
}

/** A future (not today) date with an open seeded slot, so tests don't depend on the clock. */
async function futureDay() {
  const tomorrow = addDaysYmd(businessNow().today, 1);
  const days = (await availability(tomorrow)).days.filter((d) => d.slots.length && d.surchargeCents === 0);
  expect(days.length).toBeGreaterThan(0);
  return days[0]!;
}

function checkoutBody(items: unknown[], deliveryDate: string, deliverySlotId: string) {
  return {
    items,
    buyer: { name: "Test Buyer", email: "commerce-test@example.com", phone: "0412 345 678" },
    recipient: { name: "Test Recipient", phone: "0398765432", line1: "1 Test St", suburb: "Richmond", postcode: POSTCODE },
    deliveryDate,
    deliverySlotId,
    cardMessage: "Happy testing",
  };
}

async function checkout(body: object) {
  const res = await request(app).post("/v1/checkout").send(body);
  if (res.status === 201) created.orders.push(res.body.orderId);
  return res;
}

beforeAll(async () => {
  catalogue = (await request(app).get("/v1/builder/catalogue")).body;
  validDesign = buildDesign(catalogue);
  for (const f of await prisma.flowerVariant.findMany()) flowerStock.set(f.id, f.stock);
  for (const a of await prisma.addon.findMany()) addonStock.set(a.id, a.stock);
});

afterAll(async () => {
  // Undo everything so the seeded DB (and other suites) are unaffected.
  await prisma.order.deleteMany({ where: { id: { in: created.orders } } });
  await prisma.design.deleteMany({ where: { id: { in: created.designs } } });
  await prisma.deliverySlot.deleteMany({ where: { id: { in: created.slots } } });
  await prisma.peakDay.deleteMany({ where: { id: { in: created.peaks } } });
  await prisma.stripeEvent.deleteMany({ where: { id: { in: created.events } } });
  for (const [id, stock] of flowerStock) await prisma.flowerVariant.update({ where: { id }, data: { stock } });
  for (const [id, stock] of addonStock) await prisma.addon.update({ where: { id }, data: { stock } });
  for (const f of created.files) await rm(path.join(LOCAL_UPLOAD_DIR, f), { force: true });
  await prisma.$disconnect();
});

async function saveDesign(design: Design = validDesign) {
  const res = await request(app).post("/v1/designs").send({ design, name: "Test bouquet" });
  if (res.status === 201) created.designs.push(res.body.design.id);
  return res;
}

describe("public config", () => {
  it("GET /v1/config reports dev payment mode", async () => {
    const res = await request(app).get("/v1/config");
    expect(res.body).toEqual({ devPayments: true, stripe: false });
  });

  it("GET /v1/addons lists active add-ons", async () => {
    const res = await request(app).get("/v1/addons");
    expect(res.status).toBe(200);
    const vase = res.body.addons.find((a: { id: string }) => a.id === "addon-vase");
    expect(vase).toMatchObject({ name: "Glass vase", priceCents: 2500 });
    expect(typeof vase.inStock).toBe("boolean");
  });
});

describe("delivery availability", () => {
  it("returns days with slots", async () => {
    const body = await availability();
    expect(body).toMatchObject({ postcode: POSTCODE, delivers: true, feeCents: 1200 });
    expect(body.days.length).toBeGreaterThan(0);
    const day = body.days[0]!;
    expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(day.slots[0]).toEqual(
      expect.objectContaining({ id: expect.any(String), label: expect.any(String), remaining: expect.any(Number) }),
    );
  });

  it("reports undeliverable postcodes and validates input", async () => {
    const no = await request(app).get("/v1/delivery/availability?postcode=3999");
    expect(no.body).toEqual({ postcode: "3999", delivers: false, days: [] });
    const bad = await request(app).get("/v1/delivery/availability?postcode=abc");
    expect(bad.status).toBe(400);
  });
});

describe("cart quote", () => {
  it("prices items server-side with GST included", async () => {
    const res = await request(app)
      .post("/v1/cart/quote")
      .send({ items: [{ type: "ADDON", addonId: "addon-vase", quantity: 2 }], postcode: POSTCODE });
    expect(res.status).toBe(200);
    expect(res.body.subtotalCents).toBe(5000);
    expect(res.body.deliveryFeeCents).toBe(1200);
    expect(res.body.totalCents).toBe(6200);
    expect(res.body.gstCents).toBe(Math.round(6200 / 11));
    expect(res.body.issues).toEqual([]);
    expect(res.body.resolved).toBeUndefined(); // internal fields are not leaked
  });

  it("adds the peak-day surcharge when a delivery date is given", async () => {
    const day = await futureDay();
    const peak = await prisma.peakDay.create({ data: { date: ymdToDbDate(day.date), surchargeCents: 1500 } });
    created.peaks.push(peak.id);
    const res = await request(app)
      .post("/v1/cart/quote")
      .send({ items: [{ type: "ADDON", addonId: "addon-vase", quantity: 1 }], postcode: POSTCODE, deliveryDate: day.date });
    expect(res.body.deliveryFeeCents).toBe(1200 + 1500);
    await prisma.peakDay.delete({ where: { id: peak.id } });
  });

  it("flags undeliverable postcodes and invalid coupons", async () => {
    const res = await request(app)
      .post("/v1/cart/quote")
      .send({ items: [{ type: "ADDON", addonId: "addon-vase", quantity: 1 }], postcode: "3999", couponCode: "NOPE-NOT-REAL" });
    expect(res.body.issues.length).toBeGreaterThan(0);
    expect(res.body.coupon).toMatchObject({ code: "NOPE-NOT-REAL", valid: false });
    expect(res.body.discountCents).toBe(0);
  });
});

describe("designs", () => {
  it("rejects an invalid design with 422", async () => {
    const res = await saveDesign({ ...validDesign, placements: validDesign.placements.slice(0, 1) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("DESIGN_INVALID");
    expect(res.body.error.details.issues.some((i: { code: string }) => i.code === "TOO_FEW_STEMS")).toBe(true);
  });

  it("saves a valid design with a server price and shares it", async () => {
    const res = await saveDesign();
    expect(res.status).toBe(201);
    expect(res.body.design.priceCents).toBeGreaterThan(catalogue.templates[0]!.basePriceCents);
    const shared = await request(app).get(`/v1/designs/share/${res.body.design.shareToken}`);
    expect(shared.status).toBe(200);
    expect(shared.body.design.id).toBe(res.body.design.id);
  });

  it("accepts one thumbnail for a guest design and validates the image", async () => {
    const { body } = await saveDesign();
    const id = body.design.id;
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");

    const bad = await request(app).post(`/v1/designs/${id}/thumbnail`).send({ dataUrl: `data:image/png;base64,${Buffer.from("hello").toString("base64")}` });
    expect(bad.status).toBe(400);

    const ok = await request(app).post(`/v1/designs/${id}/thumbnail`).send({ dataUrl: `data:image/png;base64,${png}` });
    expect(ok.status).toBe(200);
    expect(ok.body.thumbnailUrl).toMatch(/\/uploads\/thumbnails\/[A-Za-z0-9_-]+\.png$/);
    created.files.push(ok.body.thumbnailUrl.split("/uploads/")[1]);

    const again = await request(app).post(`/v1/designs/${id}/thumbnail`).send({ dataUrl: `data:image/png;base64,${png}` });
    expect(again.status).toBe(403);
  });
});

describe("guest checkout (dev payment mode)", () => {
  it("creates a pending order, simulated payment marks it PAID and decrements stock", async () => {
    const day = await futureDay();
    const { body: saved } = await saveDesign();
    const vaseBefore = (await prisma.addon.findUniqueOrThrow({ where: { id: "addon-vase" } })).stock!;
    const flowerId = validDesign.placements[0]!.flowerVariantId;
    const stemsOfFlower = validDesign.placements.filter((p) => p.flowerVariantId === flowerId).length;
    const flowerBefore = (await prisma.flowerVariant.findUniqueOrThrow({ where: { id: flowerId } })).stock;

    const res = await checkout(
      checkoutBody(
        [
          { type: "CUSTOM_DESIGN", designId: saved.design.id, quantity: 1 },
          { type: "ADDON", addonId: "addon-vase", quantity: 1 },
        ],
        day.date,
        day.slots[0]!.id,
      ),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ devPayment: true, clientSecret: null });
    expect(res.body.totalCents).toBe(saved.design.priceCents + 2500 + 1200);

    const pending = await request(app).get(`/v1/orders/track/${res.body.accessToken}`);
    expect(pending.status).toBe(200);
    expect(pending.body.order.status).toBe("PENDING_PAYMENT");
    expect(pending.body.order.events).toBeUndefined();

    const paid = await request(app).post(`/v1/dev/orders/${res.body.accessToken}/pay`);
    expect(paid.status).toBe(200);
    expect(paid.body.order.status).toBe("PAID");

    const tracked = await request(app).get(`/v1/orders/track/${res.body.accessToken}`);
    expect(tracked.body.order.status).toBe("PAID");
    expect(tracked.body.order.gstCents).toBe(Math.round(res.body.totalCents / 11));

    expect((await prisma.addon.findUniqueOrThrow({ where: { id: "addon-vase" } })).stock).toBe(vaseBefore - 1);
    expect((await prisma.flowerVariant.findUniqueOrThrow({ where: { id: flowerId } })).stock).toBe(flowerBefore - stemsOfFlower);

    // Paying twice is a no-op.
    await request(app).post(`/v1/dev/orders/${res.body.accessToken}/pay`);
    expect((await prisma.addon.findUniqueOrThrow({ where: { id: "addon-vase" } })).stock).toBe(vaseBefore - 1);
  });

  it("404s for unknown tracking tokens", async () => {
    const res = await request(app).get("/v1/orders/track/this-token-does-not-exist-anywhere");
    expect(res.status).toBe(404);
  });

  it("rejects invalid checkout bodies", async () => {
    const res = await request(app).post("/v1/checkout").send({ items: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION");
  });

  it("respects slot capacity", async () => {
    const day = await futureDay();
    const slot = await prisma.deliverySlot.create({
      data: { label: "Test slot", startTime: "06:00", endTime: "07:00", capacity: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
    });
    created.slots.push(slot.id);
    const items = [{ type: "ADDON", addonId: "addon-card", quantity: 1 }];

    const first = await checkout(checkoutBody(items, day.date, slot.id));
    expect(first.status).toBe(201);
    const second = await checkout(checkoutBody(items, day.date, slot.id));
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("SLOT_UNAVAILABLE");

    const avail = await availability(day.date);
    const sameDay = avail.days.find((d) => d.date === day.date);
    expect(sameDay?.slots.some((s) => s.id === slot.id) ?? false).toBe(false);
  });
});

describe("Stripe webhook", () => {
  const post = (payload: string, signature?: string) => {
    const r = request(app).post("/v1/webhooks/stripe").set("Content-Type", "application/json");
    return (signature ? r.set("Stripe-Signature", signature) : r).send(payload);
  };
  const sign = (payload: string) => Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });

  it("rejects bad signatures", async () => {
    const payload = JSON.stringify({ id: "evt_bad", object: "event", type: "payment_intent.succeeded" });
    expect((await post(payload)).status).toBe(400);
    expect((await post(payload, "t=1,v1=deadbeef")).status).toBe(400);
  });

  it("processes payment_intent.succeeded once when the event is replayed", async () => {
    const day = await futureDay();
    const res = await checkout(checkoutBody([{ type: "ADDON", addonId: "addon-choc", quantity: 1 }], day.date, day.slots[0]!.id));
    expect(res.status).toBe(201);
    const orderId: string = res.body.orderId;
    const chocBefore = (await prisma.addon.findUniqueOrThrow({ where: { id: "addon-choc" } })).stock!;

    const suffix = Math.random().toString(36).slice(2);
    const piId = `pi_test_${suffix}`;
    const eventId = `evt_test_${suffix}`;
    created.events.push(eventId, `${eventId}_refund`);
    const payload = JSON.stringify({
      id: eventId,
      object: "event",
      type: "payment_intent.succeeded",
      data: {
        object: { id: piId, object: "payment_intent", amount_received: res.body.totalCents, currency: "aud", metadata: { orderId } },
      },
    });

    const first = await post(payload, sign(payload));
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ received: true });
    const second = await post(payload, sign(payload));
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ received: true, duplicate: true });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { events: true } });
    expect(order.status).toBe("PAID");
    expect(order.stripePaymentIntentId).toBe(piId);
    expect(order.needsAttention).toBe(false);
    expect(order.events.filter((e) => e.type === "STATUS_CHANGED").length).toBe(1);
    expect((await prisma.addon.findUniqueOrThrow({ where: { id: "addon-choc" } })).stock).toBe(chocBefore - 1);
    expect(await prisma.stripeEvent.count({ where: { id: eventId } })).toBe(1);

    // A Dashboard refund arrives as charge.refunded.
    const refund = JSON.stringify({
      id: `${eventId}_refund`,
      object: "event",
      type: "charge.refunded",
      data: { object: { id: `ch_test_${suffix}`, object: "charge", payment_intent: piId, amount_refunded: 500 } },
    });
    expect((await post(refund, sign(refund))).status).toBe(200);
    const refunded = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(refunded.refundedCents).toBe(500);
    expect(refunded.status).toBe("PAID"); // partial refund keeps the status
  });
});
