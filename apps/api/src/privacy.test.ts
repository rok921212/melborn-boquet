import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import argon2 from "argon2";
import { addDaysYmd, type AvailabilityDto } from "@bloom/shared";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { env } from "./lib/env.js";
import { randomToken } from "./lib/crypto.js";
import { businessNow } from "./lib/time.js";
import { tagsForAdminPath } from "./lib/revalidate.js";

// Cache-isolation, authorization, invalidation and concurrent-booking checks from the
// cache & customer-data audit (docs/audits/2026-12-02-cache-customer-data-audit.md).
// Runs against the seeded database in DATABASE_URL, in dev payment mode (see vitest.config.ts).
const app = createApp();
const run = randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, "x");
const emailA = `priv-a-${run}@example.test`;
const emailB = `priv-b-${run}@example.test`;
const adminEmail = `priv-admin-${run}@example.test`;
const adminPassword = randomToken(16);
const POSTCODE = "3121";

const created = { orders: [] as string[], slots: [] as string[] };
const customerA = request.agent(app);
const customerB = request.agent(app);
const admin = request.agent(app);

function checkoutBody(deliveryDate: string, deliverySlotId: string, buyerEmail: string) {
  return {
    items: [{ type: "ADDON", addonId: "addon-card", quantity: 1 }],
    buyer: { name: "Privacy Buyer", email: buyerEmail, phone: "0412 345 678" },
    recipient: { name: "Privacy Recipient", phone: "0398765432", line1: "1 Test St", suburb: "Richmond", postcode: POSTCODE },
    deliveryDate,
    deliverySlotId,
  };
}

/** A future (not today) day with at least one open slot and no surcharge. */
async function futureDate(): Promise<string> {
  const from = addDaysYmd(businessNow().today, 1);
  const res = await request(app).get(`/v1/delivery/availability?postcode=${POSTCODE}&from=${from}&to=${addDaysYmd(from, 20)}`);
  const day = (res.body as AvailabilityDto).days.find((d) => d.slots.length && d.surchargeCents === 0);
  expect(day).toBeDefined();
  return day!.date;
}

beforeAll(async () => {
  expect((await customerA.post("/v1/auth/register").send({ email: emailA, password: "customer a password" })).status).toBe(201);
  expect((await customerB.post("/v1/auth/register").send({ email: emailB, password: "customer b password" })).status).toBe(201);
  await prisma.user.create({
    data: {
      email: adminEmail,
      role: "ADMIN",
      emailVerified: new Date(),
      passwordHash: await argon2.hash(adminPassword, { type: argon2.argon2id }),
    },
  });
  expect((await admin.post("/v1/auth/login").send({ email: adminEmail, password: adminPassword })).status).toBe(200);
});

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: created.orders } } });
  await prisma.deliverySlot.deleteMany({ where: { id: { in: created.slots } } });
  await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB, adminEmail] } } });
  await prisma.$disconnect();
});

// ---------------------------------------------------------------- 2.2 / 2.4 #6: response headers

describe("cache headers on private responses", () => {
  const expectPrivate = (res: request.Response, label: string) => {
    expect(res.headers["cache-control"], label).toBe("private, no-store");
    expect(res.headers["vary"] ?? "", label).toMatch(/\bCookie\b/i);
  };

  it("customer endpoints are private, no-store and vary on Cookie", async () => {
    for (const p of ["/v1/me", "/v1/me/orders", "/v1/me/addresses", "/v1/me/designs"]) {
      const res = await customerA.get(p);
      expect(res.status, p).toBe(200);
      expectPrivate(res, p);
    }
  });

  it("errors and logged-out responses are not cacheable either", async () => {
    expectPrivate(await request(app).get("/v1/me"), "/v1/me logged out");
    expectPrivate(await request(app).get("/v1/me/orders"), "/v1/me/orders 401");
    expectPrivate(await request(app).get("/v1/orders/track/this-token-does-not-exist-anywhere"), "track 404");
  });

  it("admin endpoints are private, no-store", async () => {
    for (const p of ["/v1/admin/customers", "/v1/admin/orders", "/v1/admin/stats"]) {
      const res = await admin.get(p);
      expect(res.status, p).toBe(200);
      expectPrivate(res, p);
    }
  });

  it("guest order tracking (token in URL) is never cached", async () => {
    const date = await futureDate();
    const slot = await prisma.deliverySlot.create({
      data: { label: "Privacy slot", startTime: "05:00", endTime: "06:00", capacity: 5, weekdays: [1, 2, 3, 4, 5, 6, 7] },
    });
    created.slots.push(slot.id);
    const res = await request(app).post("/v1/checkout").send(checkoutBody(date, slot.id, `guest-${run}@example.test`));
    expect(res.status).toBe(201);
    created.orders.push(res.body.orderId);
    expectPrivate(await request(app).get(`/v1/orders/track/${res.body.accessToken}`), "track 200");
  });

  it("explicitly public data can still opt in to shared caching", async () => {
    const res = await request(app).get("/v1/delivery/zones.geojson");
    expect(res.headers["cache-control"]).toBe("public, max-age=300");
  });
});

// ---------------------------------------------------------------- 2.4 #3-4: cross-customer isolation

describe("customer A's data never reaches customer B", () => {
  let orderA: string;
  let addressA: string;

  beforeAll(async () => {
    const date = await futureDate();
    const slot = await prisma.deliverySlot.create({
      data: { label: "Isolation slot", startTime: "05:00", endTime: "06:00", capacity: 5, weekdays: [1, 2, 3, 4, 5, 6, 7] },
    });
    created.slots.push(slot.id);
    const res = await customerA.post("/v1/checkout").send(checkoutBody(date, slot.id, emailA));
    expect(res.status).toBe(201);
    orderA = res.body.orderId;
    created.orders.push(orderA);

    const addr = await customerA
      .post("/v1/me/addresses")
      .send({ name: "Alice Private", line1: "9 Secret Lane", suburb: "Richmond", postcode: POSTCODE });
    expect(addr.status).toBe(201);
    addressA = addr.body.address.id;
  });

  it("A sees their own order; B's list never contains it", async () => {
    const a = await customerA.get("/v1/me/orders");
    expect(a.body.orders.map((o: { id: string }) => o.id)).toContain(orderA);

    const b = await customerB.get("/v1/me/orders");
    expect(b.status).toBe(200);
    expect(b.body.orders.map((o: { id: string }) => o.id)).not.toContain(orderA);
    expect(JSON.stringify(b.body)).not.toContain(emailA);
  });

  it("B cannot read, change or delete A's address or reorder A's order", async () => {
    const list = await customerB.get("/v1/me/addresses");
    expect(JSON.stringify(list.body)).not.toContain("Secret Lane");
    expect((await customerB.patch(`/v1/me/addresses/${addressA}`).send({ name: "Mallory" })).status).toBe(404);
    expect((await customerB.delete(`/v1/me/addresses/${addressA}`)).status).toBe(404);
    expect((await customerB.post(`/v1/me/orders/${orderA}/reorder`)).status).toBe(404);
    // A's data is untouched.
    expect((await prisma.address.findUniqueOrThrow({ where: { id: addressA } })).name).toBe("Alice Private");
  });

  it("a customer session cannot reach admin customer data", async () => {
    for (const p of ["/v1/admin/customers", `/v1/admin/orders/${orderA}`]) {
      const res = await customerB.get(p);
      expect(res.status, p).toBe(403);
      expect(JSON.stringify(res.body)).not.toContain(emailA);
    }
  });

  it("after logout the same browser gets no customer data", async () => {
    const agent = request.agent(app);
    expect((await agent.post("/v1/auth/login").send({ email: emailA, password: "customer a password" })).status).toBe(200);
    expect((await agent.get("/v1/me")).body.user.email).toBe(emailA);
    expect((await agent.post("/v1/auth/logout")).status).toBeLessThan(300);
    expect((await agent.get("/v1/me")).body.user).toBeNull();
    expect((await agent.get("/v1/me/orders")).status).toBe(401);
  });
});

// ---------------------------------------------------------------- 2.3: invalidation

describe("catalogue cache invalidation", () => {
  const saved = { url: env.WEB_REVALIDATE_URL, secret: env.REVALIDATE_SECRET };

  afterEach(() => {
    env.WEB_REVALIDATE_URL = saved.url;
    env.REVALIDATE_SECRET = saved.secret;
    vi.restoreAllMocks();
  });

  it("maps admin resources to the web cache tags they affect", () => {
    expect(tagsForAdminPath("/products/abc")).toEqual(["products"]);
    expect(tagsForAdminPath("/stock")).toEqual(["products", "addons"]);
    expect(tagsForAdminPath("/addons/x")).toEqual(["addons"]);
    expect(tagsForAdminPath("/flowers/x")).toEqual(["flower-types"]);
    expect(tagsForAdminPath("/orders/x")).toEqual([]);
    expect(tagsForAdminPath("/coupons")).toEqual([]);
  });

  it("an admin product edit asks the web app to expire the products tag", async () => {
    env.WEB_REVALIDATE_URL = "http://web.test/api/revalidate";
    env.REVALIDATE_SECRET = "s".repeat(40);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    const product = await prisma.product.findFirstOrThrow({ where: { active: true } });
    // Writes the current value back: exercises the write path without changing the catalogue.
    const res = await admin.patch(`/v1/admin/products/${product.id}`).send({ featured: product.featured });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("http://web.test/api/revalidate");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${"s".repeat(40)}`);
    expect(JSON.parse(String(init?.body))).toEqual({ tags: ["products"] });
  });

  it("failed or rejected admin writes do not trigger invalidation", async () => {
    env.WEB_REVALIDATE_URL = "http://web.test/api/revalidate";
    env.REVALIDATE_SECRET = "s".repeat(40);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    expect((await admin.patch("/v1/admin/products/does-not-exist").send({ featured: true })).status).toBe(404);
    expect((await customerA.patch("/v1/admin/products/whatever").send({ featured: true })).status).toBe(403);
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("is a no-op when not configured", async () => {
    env.WEB_REVALIDATE_URL = undefined;
    env.REVALIDATE_SECRET = undefined;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const product = await prisma.product.findFirstOrThrow({ where: { active: true } });
    expect((await admin.patch(`/v1/admin/products/${product.id}`).send({ featured: product.featured })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- 2.3 / 2.4 #7-8: bookings

describe("concurrent bookings for the same slot", () => {
  it("never oversell capacity, and a cancellation frees the slot", async () => {
    const date = await futureDate();
    const capacity = 2;
    const slot = await prisma.deliverySlot.create({
      data: { label: "Race slot", startTime: "04:00", endTime: "05:00", capacity, weekdays: [1, 2, 3, 4, 5, 6, 7] },
    });
    created.slots.push(slot.id);

    const attempts = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        request(app).post("/v1/checkout").send(checkoutBody(date, slot.id, `race-${i}-${run}@example.test`)),
      ),
    );
    const ok = attempts.filter((r) => r.status === 201);
    for (const r of ok) created.orders.push(r.body.orderId);
    const rejected = attempts.filter((r) => r.status === 409);

    expect(ok).toHaveLength(capacity);
    expect(rejected).toHaveLength(attempts.length - capacity);
    for (const r of rejected) expect(r.body.error.code).toBe("SLOT_UNAVAILABLE");
    expect(await prisma.order.count({ where: { deliverySlotId: slot.id, status: { not: "CANCELLED" } } })).toBe(capacity);

    // Freshness: availability reflects the bookings immediately (no stale cache), and a cancelled
    // order releases its place for the next customer.
    const full = await request(app).get(`/v1/delivery/availability?postcode=${POSTCODE}&from=${date}&to=${date}`);
    expect((full.body as AvailabilityDto).days[0]?.slots.some((s) => s.id === slot.id) ?? false).toBe(false);

    await prisma.order.update({ where: { id: ok[0]!.body.orderId }, data: { status: "CANCELLED" } });
    const freed = await request(app).get(`/v1/delivery/availability?postcode=${POSTCODE}&from=${date}&to=${date}`);
    expect((freed.body as AvailabilityDto).days[0]?.slots.some((s) => s.id === slot.id)).toBe(true);
    const again = await request(app).post("/v1/checkout").send(checkoutBody(date, slot.id, `race-again-${run}@example.test`));
    expect(again.status).toBe(201);
    created.orders.push(again.body.orderId);
  });
});

// ---------------------------------------------------------------- 4: database constraints

describe("database integrity constraints", () => {
  it("rejects negative money and non-positive quantities at the database level", async () => {
    const order = await prisma.order.findFirstOrThrow({ where: { id: { in: created.orders } } });
    await expect(
      prisma.orderItem.create({
        data: { orderId: order.id, type: "ADDON", nameSnapshot: "Bad", unitPriceCents: 100, quantity: 0 },
      }),
    ).rejects.toThrow(/OrderItem_quantity_positive|check constraint/i);
    await expect(prisma.order.update({ where: { id: order.id }, data: { totalCents: -1 } })).rejects.toThrow(
      /Order_money_nonneg|Order_refund_range|check constraint/i,
    );
    await expect(
      prisma.order.update({ where: { id: order.id }, data: { refundedCents: order.totalCents + 1 } }),
    ).rejects.toThrow(/Order_refund_range|check constraint/i);
  });
});
