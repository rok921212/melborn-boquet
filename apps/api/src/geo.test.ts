import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import argon2 from "argon2";
import {
  addDaysYmd,
  distanceMetres,
  MAX_PIN_DRIFT_METRES,
  offsetMetres,
  type AvailabilityDto,
  type GeocodeDto,
} from "@bloom/shared";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { randomToken } from "./lib/crypto.js";
import { businessNow } from "./lib/time.js";
import { findZoneForPoint, POA_FILE, polygonFromPostcodes } from "./services/geo.js";
import { MOCK_SUBURBS, mockPoint } from "./services/geocoder.js";
import { runPinRetentionJob } from "./jobs/index.js";

// Runs against the seeded database (`pnpm db:seed`) with the mock geocoder (no PLACES_API_KEY).
const app = createApp();
const run = randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, "x");
const adminEmail = `geo-admin-${run}@example.test`;
const customerEmail = `geo-cust-${run}@example.test`;
const adminPassword = randomToken(16);
const admin = request.agent(app);
const customer = request.agent(app);

const created = { orders: [] as string[], zones: [] as string[], placeIds: [] as string[] };

/** Temporary zone far from the seeded ones (Dandenong), with no postcodes so other suites are unaffected. */
const DANDENONG = { lat: -37.987, lng: 145.215 };
const box = (c: { lat: number; lng: number }, d: number) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [c.lng - d, c.lat - d],
      [c.lng + d, c.lat - d],
      [c.lng + d, c.lat + d],
      [c.lng - d, c.lat + d],
      [c.lng - d, c.lat - d],
    ],
  ],
});
const TEMP_FEE = 2345;
let tempZoneId: string;
let productSizeId: string;
let day: { date: string; slotId: string };

function checkoutBody(extra: object = {}) {
  return {
    items: [{ type: "PRODUCT", productSizeId, quantity: 1 }],
    buyer: { name: "Geo Buyer", email: "geo-test@example.com", phone: "0412 345 678" },
    recipient: { name: "Geo Recipient", phone: "0398765432", line1: "1 Test St", suburb: "Richmond", postcode: "3121" },
    deliveryDate: day.date,
    deliverySlotId: day.slotId,
    ...extra,
  };
}

async function checkout(body: object) {
  const res = await request(app).post("/v1/checkout").send(body);
  if (res.status === 201) created.orders.push(res.body.orderId);
  return res;
}

beforeAll(async () => {
  await prisma.user.create({
    data: {
      email: adminEmail,
      role: "ADMIN",
      emailVerified: new Date(),
      passwordHash: await argon2.hash(adminPassword, { type: argon2.argon2id }),
    },
  });
  expect((await admin.post("/v1/auth/login").send({ email: adminEmail, password: adminPassword })).status).toBe(200);
  expect((await customer.post("/v1/auth/register").send({ email: customerEmail, password: "customer password" })).status).toBe(201);

  const zone = await prisma.deliveryZone.create({
    data: { name: `Test Dandenong ${run}`, postcodes: [], feeCents: TEMP_FEE, polygon: box(DANDENONG, 0.02), colourHex: "#123456" },
  });
  tempZoneId = zone.id;
  created.zones.push(zone.id);

  const size = await prisma.productSize.findFirst({ where: { stock: null, product: { active: true } } });
  productSizeId = size!.id;

  const from = addDaysYmd(businessNow().today, 1);
  const avail: AvailabilityDto = (
    await request(app).get(`/v1/delivery/availability?postcode=3121&from=${from}&to=${addDaysYmd(from, 20)}`)
  ).body;
  const d = avail.days.find((x) => x.slots.length && x.surchargeCents === 0)!;
  day = { date: d.date, slotId: d.slots[0]!.id };
});

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: created.orders } } });
  await prisma.deliveryZone.deleteMany({ where: { id: { in: created.zones } } });
  await prisma.geocodeCache.deleteMany({ where: { placeId: { in: created.placeIds } } });
  await prisma.user.deleteMany({ where: { email: { in: [adminEmail, customerEmail] } } });
  await prisma.$disconnect();
});

// ---------------------------------------------------------------- Unit

describe("findZoneForPoint", () => {
  const square = { id: "a", active: true, feeCents: 100, polygon: box({ lat: -37.8, lng: 145 }, 0.01) };
  const multi = {
    id: "m",
    active: true,
    feeCents: 200,
    polygon: {
      type: "MultiPolygon",
      coordinates: [box({ lat: -37.9, lng: 145 }, 0.01).coordinates, box({ lat: -37.9, lng: 145.1 }, 0.01).coordinates],
    },
  };
  const postcodeOnly = { id: "p", active: true, feeCents: 50, polygon: null };
  const inactive = { id: "i", active: false, feeCents: 1, polygon: box({ lat: -37.8, lng: 145 }, 0.05) };
  const zones = [square, multi, postcodeOnly, inactive];

  it("finds the zone containing the point", () => {
    expect(findZoneForPoint(zones, -37.8, 145)?.id).toBe("a");
  });
  it("returns null outside every polygon (and ignores inactive / polygon-less zones)", () => {
    expect(findZoneForPoint(zones, -37.85, 145)).toBeNull();
    expect(findZoneForPoint(zones, -37.835, 145.04)).toBeNull(); // only inside the inactive zone
  });
  it("treats a point on the border as inside", () => {
    expect(findZoneForPoint(zones, -37.8, 145.01)?.id).toBe("a");
    expect(findZoneForPoint(zones, -37.79, 145.01)?.id).toBe("a"); // corner
  });
  it("handles MultiPolygon parts", () => {
    expect(findZoneForPoint(zones, -37.9, 145)?.id).toBe("m");
    expect(findZoneForPoint(zones, -37.9, 145.1)?.id).toBe("m");
    expect(findZoneForPoint(zones, -37.9, 145.05)).toBeNull();
  });
  it("prefers the cheapest zone when polygons overlap", () => {
    const cheap = { id: "c", active: true, feeCents: 10, polygon: box({ lat: -37.8, lng: 145 }, 0.002) };
    expect(findZoneForPoint([square, cheap], -37.8, 145)?.id).toBe("c");
  });
});

describe("distanceMetres", () => {
  it("is roughly right", () => {
    const cbd = { lat: -37.8136, lng: 144.9631 };
    expect(distanceMetres(cbd, cbd)).toBe(0);
    expect(distanceMetres(cbd, offsetMetres(cbd, 500, 0))).toBeCloseTo(500, -1); // offsetMetres is a flat-earth approximation
    // CBD → St Kilda is about 6 km
    const d = distanceMetres(cbd, { lat: -37.8676, lng: 144.9809 });
    expect(d).toBeGreaterThan(5_500);
    expect(d).toBeLessThan(6_500);
  });
});

describe("seeded zone shapes + mock suburbs", () => {
  it("every mock suburb lands in the zone that lists its postcode (or none)", async () => {
    const zones = await prisma.deliveryZone.findMany({ where: { id: { in: ["zone-cbd", "zone-east", "zone-bayside"] } } });
    expect(zones.every((z) => z.polygon)).toBe(true);
    for (const s of MOCK_SUBURBS) {
      const expected = zones.find((z) => z.postcodes.includes(s.postcode))?.id ?? null;
      for (const key of ["_", "12-smith-st", "88-chapel-st"]) {
        const p = mockPoint(s, key);
        expect(findZoneForPoint(zones, p.lat, p.lng)?.id ?? null, `${s.name} ${key}`).toBe(expected);
      }
    }
  });
});

// ---------------------------------------------------------------- Public endpoints

describe("delivery geo endpoints", () => {
  it("autocomplete + geocode via the mock provider", async () => {
    const res = await request(app).get("/v1/delivery/autocomplete").query({ q: "12 Smith St Richmond", session: "test-session-1" });
    expect(res.status).toBe(200);
    expect(res.body.suggestions[0]).toEqual({
      placeId: "mock:richmond:12-smith-st",
      primary: "12 Smith St",
      secondary: "Richmond VIC 3121",
    });
    const partial = await request(app).get("/v1/delivery/autocomplete").query({ q: "5 Chapel St South Ya" });
    expect(partial.body.suggestions[0].placeId).toBe("mock:south-yarra:5-chapel-st");

    expect((await request(app).get("/v1/delivery/autocomplete").query({ q: "ab" })).status).toBe(400);

    created.placeIds.push("mock:richmond:12-smith-st");
    const geo = await request(app).get("/v1/delivery/geocode").query({ placeId: "mock:richmond:12-smith-st" });
    expect(geo.status).toBe(200);
    const g: GeocodeDto = geo.body;
    expect(g).toMatchObject({ placeId: "mock:richmond:12-smith-st", postcode: "3121", suburb: "Richmond", line1: "12 Smith St" });
    expect(distanceMetres(g, { lat: -37.823, lng: 144.998 })).toBeLessThan(300);
    // Cached and stable
    expect(await prisma.geocodeCache.findUnique({ where: { placeId: g.placeId } })).not.toBeNull();
    expect((await request(app).get("/v1/delivery/geocode").query({ placeId: g.placeId })).body).toEqual(g);

    expect((await request(app).get("/v1/delivery/geocode").query({ placeId: "mock:nowhere:1-x" })).status).toBe(404);
  });

  it("check-point resolves zones, validates bounds", async () => {
    const inCbd = await request(app).post("/v1/delivery/check-point").send({ lat: -37.823, lng: 144.998 });
    expect(inCbd.body).toEqual({ delivers: true, zoneId: "zone-cbd", name: "CBD & Inner City", feeCents: 1200, matchedBy: "polygon" });

    const temp = await request(app).post("/v1/delivery/check-point").send({ ...DANDENONG, postcode: "3175" });
    expect(temp.body).toMatchObject({ delivers: true, zoneId: tempZoneId, feeCents: TEMP_FEE });

    const frankston = await request(app).post("/v1/delivery/check-point").send({ lat: -38.144, lng: 145.126, postcode: "3199" });
    expect(frankston.body).toEqual({ delivers: false, code: "NOT_DELIVERED" });

    const sydney = await request(app).post("/v1/delivery/check-point").send({ lat: -33.87, lng: 151.21 });
    expect(sydney.status).toBe(400);
  });

  it("zones.geojson lists active zones with polygons", async () => {
    const res = await request(app).get("/v1/delivery/zones.geojson");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=300");
    expect(res.body.type).toBe("FeatureCollection");
    const cbd = res.body.features.find((f: { id: string }) => f.id === "zone-cbd");
    expect(cbd.properties).toMatchObject({ id: "zone-cbd", name: "CBD & Inner City", feeCents: 1200 });
    expect(cbd.properties.colourHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(cbd.geometry.type).toBe("Polygon");
  });

  it("cart quote uses the pin's zone fee", async () => {
    const base = { items: [{ type: "PRODUCT", productSizeId, quantity: 1 }], postcode: "3121" };
    const plain = await request(app).post("/v1/cart/quote").send(base);
    expect(plain.body.deliveryFeeCents).toBe(1200);
    const pinned = await request(app).post("/v1/cart/quote").send({ ...base, deliveryLat: DANDENONG.lat, deliveryLng: DANDENONG.lng });
    expect(pinned.body.deliveryFeeCents).toBe(TEMP_FEE);
    expect(pinned.body.delivery).toMatchObject({ delivers: true });
    const outside = await request(app).post("/v1/cart/quote").send({ ...base, deliveryLat: -38.144, deliveryLng: 145.126 });
    expect(outside.body.delivery.delivers).toBe(false);
    expect(outside.body.issues.length).toBeGreaterThan(0);
    expect((await request(app).post("/v1/cart/quote").send({ ...base, deliveryLat: -37.8 })).status).toBe(400);
  });
});

// ---------------------------------------------------------------- Checkout

describe("checkout with a drop-off pin", () => {
  it("rejects coordinates outside Melbourne (400) and a pin outside every zone (409)", async () => {
    expect((await checkout(checkoutBody({ deliveryLat: -33.87, deliveryLng: 151.21 }))).status).toBe(400);
    const res = await checkout(
      checkoutBody({
        recipient: { name: "R", phone: "0398765432", line1: "1 Test St", suburb: "Frankston", postcode: "3199" },
        deliveryLat: -38.144,
        deliveryLng: 145.126,
      }),
    );
    expect(res.status).toBe(409);
    expect(res.body.error?.code ?? res.body.code).toBe("OUTSIDE_DELIVERY_AREA");
  });

  it("uses the pin's zone fee, logs ZONE_MISMATCH and ignores client fee/drift", async () => {
    const res = await checkout(
      checkoutBody({
        deliveryLat: DANDENONG.lat,
        deliveryLng: DANDENONG.lng,
        deliveryFeeCents: 1,
        pinDriftMetres: 0,
        pinAdjusted: false,
        zoneId: "zone-cbd",
      }),
    );
    expect(res.status).toBe(201);
    const order = await prisma.order.findUnique({ where: { id: res.body.orderId }, include: { events: true } });
    expect(order).toMatchObject({
      deliveryFeeCents: TEMP_FEE,
      zoneId: tempZoneId,
      deliveryZoneName: `Test Dandenong ${run}`,
      deliveryLat: DANDENONG.lat,
      deliveryLng: DANDENONG.lng,
      pinAdjusted: false,
      pinDriftMetres: null,
    });
    const mismatch = order!.events.find((e) => e.type === "ZONE_MISMATCH");
    expect(mismatch?.data).toMatchObject({ pinZoneId: tempZoneId, postcodeZoneId: "zone-cbd" });
  });

  it("without a pin keeps the postcode rules and snapshots zoneId", async () => {
    const res = await checkout(checkoutBody());
    expect(res.status).toBe(201);
    const order = await prisma.order.findUnique({ where: { id: res.body.orderId }, include: { events: true } });
    expect(order).toMatchObject({ deliveryFeeCents: 1200, zoneId: "zone-cbd", deliveryLat: null, pinAdjusted: false });
    expect(order!.events.some((e) => e.type === "ZONE_MISMATCH")).toBe(false);
  });

  it("recomputes drift server-side and requires a note past MAX_PIN_DRIFT_METRES", async () => {
    const placeId = "mock:dandenong:1-test-st";
    created.placeIds.push(placeId);
    const anchor: GeocodeDto = (await request(app).get("/v1/delivery/geocode").query({ placeId })).body;
    const far = offsetMetres(anchor, MAX_PIN_DRIFT_METRES + 250, 0);
    const recipient = { name: "R", phone: "0398765432", line1: "1 Test St", suburb: "Dandenong", postcode: "3175" };
    const body = checkoutBody({ recipient, deliveryLat: far.lat, deliveryLng: far.lng, geocodePlaceId: placeId, pinDriftMetres: 1 });

    const noNote = await checkout(body);
    expect(noNote.status).toBe(409);
    expect(noNote.body.error?.code ?? noNote.body.code).toBe("PIN_NOTE_REQUIRED");

    const ok = await checkout({ ...body, deliveryNotes: "Side gate behind the shop" });
    expect(ok.status).toBe(201);
    const order = await prisma.order.findUnique({ where: { id: ok.body.orderId } });
    expect(order!.pinAdjusted).toBe(true);
    expect(order!.pinDriftMetres).toBeGreaterThan(MAX_PIN_DRIFT_METRES + 200);
    expect(order!.pinDriftMetres).toBeLessThan(MAX_PIN_DRIFT_METRES + 300);
    expect(order!.geocodePlaceId).toBe(placeId);
    expect(order!.zoneId).toBe(tempZoneId);

    // Small adjustment: no note needed.
    const near = offsetMetres(anchor, 20, 0);
    const small = await checkout({ ...body, deliveryLat: near.lat, deliveryLng: near.lng });
    expect(small.status).toBe(201);
    const o2 = await prisma.order.findUnique({ where: { id: small.body.orderId } });
    expect(o2).toMatchObject({ pinAdjusted: true, pinDriftMetres: 20 });

    // Admin delivery-run map shows paid orders with pins.
    await prisma.order.update({ where: { id: small.body.orderId }, data: { status: "PAID" } });
    const map = await admin.get("/v1/admin/delivery-run/map").query({ date: day.date });
    expect(map.status).toBe(200);
    const pin = map.body.pins.find((p: { orderId: string }) => p.orderId === small.body.orderId);
    expect(pin).toMatchObject({ lat: near.lat, lng: near.lng, slotId: day.slotId, suburb: "Dandenong", pinAdjusted: true });
    expect(map.body.pins.some((p: { orderId: string }) => p.orderId === ok.body.orderId)).toBe(false); // still pending

    // Privacy job clears pins on old finished orders.
    await prisma.order.update({
      where: { id: small.body.orderId },
      data: { status: "DELIVERED", deliveryDate: new Date("2020-01-01T00:00:00Z") },
    });
    expect(await runPinRetentionJob()).toBeGreaterThanOrEqual(1);
    const cleared = await prisma.order.findUnique({ where: { id: small.body.orderId } });
    expect(cleared).toMatchObject({ deliveryLat: null, deliveryLng: null, suburb: "Dandenong" });
  });
});

// ---------------------------------------------------------------- Accounts + admin

describe("saved addresses keep the pin", () => {
  it("stores and clears lat/lng/placeId", async () => {
    const res = await customer.post("/v1/me/addresses").send({
      name: "Mum",
      line1: "12 Smith St",
      suburb: "Richmond",
      postcode: "3121",
      lat: -37.823,
      lng: 144.998,
      placeId: "mock:richmond:12-smith-st",
    });
    expect(res.status).toBe(201);
    expect(res.body.address).toMatchObject({ lat: -37.823, lng: 144.998, placeId: "mock:richmond:12-smith-st" });
    const id = res.body.address.id;
    expect((await customer.patch(`/v1/me/addresses/${id}`).send({ lat: -37.83 })).status).toBe(400);
    const moved = await customer.patch(`/v1/me/addresses/${id}`).send({ lat: -37.824, lng: 144.997 });
    expect(moved.body.address).toMatchObject({ lat: -37.824, lng: 144.997 });
    const cleared = await customer.patch(`/v1/me/addresses/${id}`).send({ lat: null, lng: null, placeId: null });
    expect(cleared.body.address).toMatchObject({ lat: null, lng: null, placeId: null, line1: "12 Smith St" });
  });
});

describe("admin zones with polygons", () => {
  it("validates and saves polygons and colours", async () => {
    const base = { name: `Test zone ${run}`, postcodes: [], feeCents: 999 };
    const open = { type: "Polygon", coordinates: [[[145, -37.8], [145.01, -37.8], [145.01, -37.81], [145, -37.81]]] };
    expect((await admin.post("/v1/admin/zones").send({ ...base, polygon: open })).status).toBe(400);
    const latLngSwapped = { type: "Polygon", coordinates: [[[-37.8, 145], [-37.8, 145.01], [-37.81, 145.01], [-37.8, 145]]] };
    expect((await admin.post("/v1/admin/zones").send({ ...base, polygon: latLngSwapped })).status).toBe(400);
    expect((await admin.post("/v1/admin/zones").send({ ...base, colourHex: "pink" })).status).toBe(400);

    const ok = await admin.post("/v1/admin/zones").send({ ...base, polygon: box({ lat: -38.3, lng: 144.5 }, 0.01), colourHex: "#AABBCC" });
    expect(ok.status).toBe(201);
    created.zones.push(ok.body.item.id);
    expect(ok.body.item).toMatchObject({ colourHex: "#AABBCC", polygon: { type: "Polygon" } });

    const cleared = await admin.patch(`/v1/admin/zones/${ok.body.item.id}`).send({ polygon: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.item.polygon).toBeNull();
    expect(cleared.body.item.colourHex).toBe("#AABBCC");
  });

  it("import-postcodes needs a boundary file", async () => {
    if (existsSync(POA_FILE)) return; // a real ABS file has been imported on this machine
    const res = await admin.post("/v1/admin/zones/import-postcodes").send({ zoneId: tempZoneId });
    expect(res.status).toBe(409);
    expect(res.body.error?.code ?? res.body.code).toBe("NO_BOUNDARIES");
  });

  it("merges postal-area shapes into one simplified polygon", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "poa-"));
    const file = path.join(dir, "poa.geojson");
    const feature = (postcode: string, lng: number) => ({
      type: "Feature",
      properties: { postcode },
      geometry: box({ lat: -37.8, lng }, 0.01),
    });
    // 3990 and 3991 overlap slightly (union → Polygon); 3992 is separate (→ MultiPolygon).
    await writeFile(file, JSON.stringify({ type: "FeatureCollection", features: [feature("3990", 145), feature("3991", 145.019), feature("3992", 145.2)] }));
    try {
      const merged = await polygonFromPostcodes(["3990", "3991"], file);
      expect(merged.type).toBe("Polygon");
      expect(findZoneForPoint([{ id: "x", active: true, feeCents: 0, polygon: merged }], -37.8, 145.01)?.id).toBe("x");
      const multi = await polygonFromPostcodes(["3990", "3992"], file);
      expect(multi.type).toBe("MultiPolygon");
      await expect(polygonFromPostcodes(["3000"], file)).rejects.toMatchObject({ code: "NO_BOUNDARIES" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
