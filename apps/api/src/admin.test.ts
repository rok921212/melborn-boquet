import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import argon2 from "argon2";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { env } from "./lib/env.js";
import { randomToken } from "./lib/crypto.js";
import { LOCAL_UPLOAD_DIR } from "./lib/storage.js";

// Runs against the seeded database in DATABASE_URL (`pnpm db:seed`).
const app = createApp();
const run = randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, "x");
const adminEmail = `admin-${run}@example.test`;
const customerEmail = `cust-${run}@example.test`;
const adminPassword = randomToken(16);
const couponCode = `TEST${run.toUpperCase()}`.slice(0, 20);
const peakDate = "2031-03-03";
const createdOrders: string[] = [];
const uploadedKeys: string[] = [];

const admin = request.agent(app);
const customer = request.agent(app);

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
});

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: createdOrders } } });
  await prisma.coupon.deleteMany({ where: { code: couponCode } });
  await prisma.peakDay.deleteMany({ where: { date: new Date(`${peakDate}T00:00:00Z`) } });
  await prisma.user.deleteMany({ where: { email: { in: [adminEmail, customerEmail] } } });
  for (const key of uploadedKeys) await rm(path.join(LOCAL_UPLOAD_DIR, key), { force: true });
  await prisma.$disconnect();
});

describe("admin permissions", () => {
  const paths = ["/v1/admin/stats", "/v1/admin/orders", "/v1/admin/coupons", "/v1/admin/settings", "/v1/admin/stock"];

  it("401 when logged out", async () => {
    for (const p of paths) {
      const res = await request(app).get(p);
      expect(res.status, p).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
    }
    expect((await request(app).post("/v1/admin/coupons").send({ code: "X" })).status).toBe(401);
  });

  it("403 for a customer", async () => {
    for (const p of paths) {
      const res = await customer.get(p);
      expect(res.status, p).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
    expect((await customer.patch("/v1/admin/settings").send({ businessName: "Pwned" })).status).toBe(403);
  });
});

describe("admin endpoints", () => {
  it("stats has the AdminStatsDto shape", async () => {
    const res = await admin.get("/v1/admin/stats");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      ordersToday: expect.any(Number),
      revenue: { todayCents: expect.any(Number), last7Cents: expect.any(Number), last30Cents: expect.any(Number) },
      needsAttention: expect.any(Number),
    });
    expect(res.body.revenueByDay).toHaveLength(30);
    expect(res.body.revenueByDay.at(-1).date).toBe(res.body.today);
    expect(Array.isArray(res.body.slotLoad)).toBe(true);
    expect(Array.isArray(res.body.lowStock)).toBe(true);
  });

  it("coupon CRUD happy path", async () => {
    const created = await admin
      .post("/v1/admin/coupons")
      .send({ code: couponCode.toLowerCase(), percentOff: 15, minSubtotalCents: 3000 });
    expect(created.status).toBe(201);
    expect(created.body.item).toMatchObject({ code: couponCode, percentOff: 15, amountOffCents: null, active: true, uses: 0 });
    const id = created.body.item.id as string;

    const dup = await admin.post("/v1/admin/coupons").send({ code: couponCode, amountOffCents: 500 });
    expect(dup.status).toBe(409);

    const both = await admin.post("/v1/admin/coupons").send({ code: `${couponCode}X`, percentOff: 10, amountOffCents: 500 });
    expect(both.status).toBe(400);
    const tooMuch = await admin.post("/v1/admin/coupons").send({ code: `${couponCode}X`, percentOff: 101 });
    expect(tooMuch.status).toBe(400);

    const list = await admin.get("/v1/admin/coupons");
    expect(list.status).toBe(200);
    expect(list.body.items.map((c: { code: string }) => c.code)).toContain(couponCode);

    // Switch from percent to fixed amount; adding an amount while percent is still set is rejected.
    expect((await admin.patch(`/v1/admin/coupons/${id}`).send({ amountOffCents: 500 })).status).toBe(400);
    const patched = await admin
      .patch(`/v1/admin/coupons/${id}`)
      .send({ percentOff: null, amountOffCents: 500, expiresAt: "2031-01-01T00:00:00.000Z" });
    expect(patched.status).toBe(200);
    expect(patched.body.item).toMatchObject({ percentOff: null, amountOffCents: 500, minSubtotalCents: 3000, active: true });
    expect(patched.body.item.expiresAt).toBe("2031-01-01T00:00:00.000Z");

    expect((await admin.delete(`/v1/admin/coupons/${id}`)).status).toBe(204);
    const row = await prisma.coupon.findUniqueOrThrow({ where: { id } });
    expect(row.active).toBe(false);
    expect((await admin.patch("/v1/admin/coupons/missing").send({ active: true })).status).toBe(404);
  });

  it("peak days use YYYY-MM-DD dates", async () => {
    const res = await admin.post("/v1/admin/peak-days").send({ date: peakDate, name: "Test day", extraCapacity: 3 });
    expect(res.status).toBe(201);
    expect(res.body.item).toMatchObject({ date: peakDate, extraCapacity: 3, surchargeCents: 0 });
    expect((await admin.post("/v1/admin/peak-days").send({ date: peakDate })).status).toBe(409);
    expect((await admin.delete(`/v1/admin/peak-days/${res.body.item.id}`)).status).toBe(204);
    expect(await prisma.peakDay.count({ where: { id: res.body.item.id } })).toBe(0);
  });

  it("templates reject maxStems above the slot count", async () => {
    const slots = [{ id: "a", position: [0, 1, 0], normal: [0, 1, 0], ring: "CENTER", accepts: ["FOCAL"] }];
    const res = await admin
      .post("/v1/admin/templates")
      .send({ name: "Bad", baseModelUrl: "/models/x.glb", slots, minStems: 1, maxStems: 2, basePriceCents: 1000 });
    expect(res.status).toBe(400);
  });

  it("settings validates the cut-off time", async () => {
    const get = await admin.get("/v1/admin/settings");
    expect(get.status).toBe(200);
    expect(get.body.settings.businessName).toEqual(expect.any(String));
    const bad = await admin.patch("/v1/admin/settings").send({ sameDayCutoff: "25:00" });
    expect(bad.status).toBe(400);
    const same = await admin.patch("/v1/admin/settings").send({ sameDayCutoff: get.body.settings.sameDayCutoff });
    expect(same.status).toBe(200);
  });

  it("orders: list/search, detail with events, note, attention flag, status transition", async () => {
    const order = await prisma.order.create({
      data: {
        accessToken: randomToken(24),
        status: "PAID",
        paidAt: new Date(),
        buyerName: "Admin Test",
        buyerEmail: customerEmail,
        buyerPhone: "0400000000",
        recipientName: "R",
        recipientPhone: "0400000001",
        addressLine1: "1 Test St",
        suburb: "Richmond",
        postcode: "3121",
        deliveryDate: new Date("2030-01-08T00:00:00Z"),
        deliverySlotId: "slot-am",
        deliveryZoneName: "CBD & Inner City",
        subtotalCents: 8995,
        deliveryFeeCents: 1200,
        totalCents: 10195,
        gstCents: 927,
        items: { create: [{ type: "ADDON", addonId: "addon-card", nameSnapshot: "Card", unitPriceCents: 600, quantity: 1 }] },
      },
    });
    createdOrders.push(order.id);

    const list = await admin.get(`/v1/admin/orders?q=${encodeURIComponent(customerEmail)}&pageSize=5`);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 1, page: 1, pageSize: 5 });
    expect(list.body.orders[0].id).toBe(order.id);
    const byNumber = await admin.get(`/v1/admin/orders?q=%23${order.orderNumber}`);
    expect(byNumber.body.orders.map((o: { id: string }) => o.id)).toContain(order.id);

    const patched = await admin.patch(`/v1/admin/orders/${order.id}`).send({ note: "Call before delivery", needsAttention: true });
    expect(patched.status).toBe(200);
    expect(patched.body.order.needsAttention).toBe(true);
    expect(patched.body.order.events.map((e: { type: string }) => e.type)).toContain("NOTE");

    const status = await admin.patch(`/v1/admin/orders/${order.id}`).send({ status: "IN_PREPARATION" });
    expect(status.body.order.status).toBe("IN_PREPARATION");
    const bad = await admin.patch(`/v1/admin/orders/${order.id}`).send({ status: "PENDING_PAYMENT" });
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe("BAD_TRANSITION");

    const run = await admin.get("/v1/admin/delivery-run?date=2030-01-08");
    expect(run.status).toBe(200);
    const zone = run.body.slots[0].zones.find((z: { zoneName: string }) => z.zoneName === "CBD & Inner City");
    expect(zone.orders.map((o: { id: string }) => o.id)).toContain(order.id);

    const customers = await admin.get(`/v1/admin/customers?q=${encodeURIComponent(customerEmail)}`);
    expect(customers.status).toBe(200);
    expect(customers.body.customers).toEqual([
      expect.objectContaining({ email: customerEmail, orderCount: 1, totalSpentCents: 10195, hasAccount: true }),
    ]);
  });

  it("products: create with sizes, PATCH replaces the list keeping sent ids, soft delete", async () => {
    const slug = `test-${run}`;
    const created = await admin.post("/v1/admin/products").send({
      slug,
      name: "Test Bunch",
      description: "x",
      sizes: [
        { name: "Standard", priceCents: 5000, sortOrder: 0 },
        { name: "Deluxe", priceCents: 7000, sortOrder: 1 },
      ],
    });
    expect(created.status).toBe(201);
    const id = created.body.item.id as string;
    try {
      const [std] = created.body.item.sizes as { id: string }[];
      const patched = await admin.patch(`/v1/admin/products/${id}`).send({
        featured: true,
        sizes: [
          { id: std!.id, name: "Standard", priceCents: 5500, stock: 4, sortOrder: 0 },
          { name: "Grand", priceCents: 9000, sortOrder: 2 },
        ],
      });
      expect(patched.status).toBe(200);
      expect(patched.body.item.featured).toBe(true);
      expect(patched.body.item.sizes.map((s: { name: string }) => s.name)).toEqual(["Standard", "Grand"]);
      expect(patched.body.item.sizes[0]).toMatchObject({ id: std!.id, priceCents: 5500, stock: 4 });
      expect((await admin.post("/v1/admin/products").send({ slug, name: "Dup", sizes: [{ name: "S", priceCents: 1 }] })).status).toBe(409);
      expect((await admin.delete(`/v1/admin/products/${id}`)).status).toBe(204);
      expect((await prisma.product.findUniqueOrThrow({ where: { id } })).active).toBe(false);
    } finally {
      await prisma.product.delete({ where: { id } });
    }
  });

  it("stock: GET lists everything; PATCH is all-or-nothing", async () => {
    const get = await admin.get("/v1/admin/stock");
    expect(get.status).toBe(200);
    const flower = get.body.flowers.find((f: { id: string }) => f.id === "tulip-white");
    expect(flower).toMatchObject({ name: "Tulip (White)" });
    expect(get.body.productSizes.length).toBeGreaterThan(0);
    expect(get.body.addons.length).toBeGreaterThan(0);

    const bad = await admin
      .patch("/v1/admin/stock")
      .send({ flowers: [{ id: "tulip-white", stock: flower.stock + 1 }], addons: [{ id: "missing", stock: 1 }] });
    expect(bad.status).toBe(404);
    expect((await prisma.flowerVariant.findUniqueOrThrow({ where: { id: "tulip-white" } })).stock).toBe(flower.stock);

    const ok = await admin.patch("/v1/admin/stock").send({ flowers: [{ id: "tulip-white", stock: flower.stock, lowStockAt: flower.lowStockAt }] });
    expect(ok.status).toBe(204);
  });

  it("local uploads: issue a key, then PUT the bytes", async () => {
    const res = await admin.post("/v1/admin/uploads").send({ contentType: "image/png", folder: "products" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ method: "PUT", headers: { "Content-Type": "image/png" } });
    expect(res.body.key).toMatch(/^products\/[A-Za-z0-9_-]+\.png$/);
    if (env.STORAGE_BUCKET) return; // S3 mode: the browser PUTs straight to the bucket

    const url = new URL(res.body.uploadUrl);
    uploadedKeys.push(res.body.key);
    const wrongType = await admin.put(url.pathname).set("Content-Type", "image/jpeg").send(Buffer.from("x"));
    expect(wrongType.status).toBe(415);
    const ok = await admin.put(url.pathname).set("Content-Type", "image/png").send(Buffer.from([137, 80, 78, 71]));
    expect(ok.status).toBe(200);
    expect(ok.body.publicUrl).toBe(res.body.publicUrl);
    // Keys are single-use and must be issued by the server.
    expect((await admin.put(url.pathname).set("Content-Type", "image/png").send(Buffer.from("x"))).status).toBe(404);
    expect((await customer.put(url.pathname).set("Content-Type", "image/png").send(Buffer.from("x"))).status).toBe(403);
  });
});
