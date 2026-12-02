import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { outbox } from "./lib/email.js";
import { randomToken } from "./lib/crypto.js";

// Runs against the seeded database in DATABASE_URL (`pnpm db:seed`).
const app = createApp();
const run = randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, "x");
const emailA = `acct-a-${run}@example.test`;
const emailB = `acct-b-${run}@example.test`;
const passwordA = "correct horse battery";
const createdOrders: string[] = [];

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: createdOrders } } });
  await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
  await prisma.$disconnect();
});

function tokenFromEmail(to: string, subject: string): string {
  const msg = [...outbox].reverse().find((m) => m.to === to && m.subject === subject);
  expect(msg, `email "${subject}" to ${to}`).toBeDefined();
  const m = /token=([A-Za-z0-9_%-]+)/.exec(msg!.text);
  expect(m).not.toBeNull();
  return decodeURIComponent(m![1]!);
}

async function createGuestOrder(buyerEmail: string) {
  const order = await prisma.order.create({
    data: {
      accessToken: randomToken(24),
      status: "PAID",
      paidAt: new Date(),
      buyerName: "Guest Buyer",
      buyerEmail,
      buyerPhone: "0400000000",
      recipientName: "Recipient",
      recipientPhone: "0400000001",
      addressLine1: "1 Test St",
      suburb: "Richmond",
      postcode: "3121",
      deliveryDate: new Date("2030-01-07T00:00:00Z"),
      deliverySlotId: "slot-am",
      deliveryZoneName: "CBD & Inner City",
      subtotalCents: 8995,
      deliveryFeeCents: 1200,
      totalCents: 10195,
      gstCents: Math.round(10195 / 11),
      items: {
        create: [
          { type: "PRODUCT", productSizeId: "p-yarra-0", nameSnapshot: "Yarra Blush — Standard", unitPriceCents: 8995, quantity: 1 },
          { type: "PRODUCT", productSizeId: "does-not-exist", nameSnapshot: "Retired bouquet", unitPriceCents: 5000, quantity: 1 },
        ],
      },
    },
  });
  createdOrders.push(order.id);
  return order;
}

describe("accounts", () => {
  const agentA = request.agent(app);

  it("GET /me is 200 with user null when logged out", async () => {
    const res = await request(app).get("/v1/me");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: null });
  });

  it("register starts a session and sends a verification email; duplicate is 409", async () => {
    const res = await agentA.post("/v1/auth/register").send({ email: emailA.toUpperCase(), password: passwordA, name: "Alice" });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: emailA, name: "Alice", role: "CUSTOMER", emailVerified: false });
    expect(res.headers["set-cookie"]?.[0]).toMatch(/bloom_session=.*HttpOnly/i);

    const me = await agentA.get("/v1/me");
    expect(me.body.user.email).toBe(emailA);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { email: emailA } });
    expect(dbUser.passwordHash).toMatch(/^\$argon2id\$/);

    const dup = await request(app).post("/v1/auth/register").send({ email: emailA, password: passwordA });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("verify-email marks the user verified and links guest orders with the same email", async () => {
    const guest = await createGuestOrder(emailA);
    const token = tokenFromEmail(emailA, "Confirm your email");

    const res = await request(app).post("/v1/auth/verify-email").send({ token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ verified: true, linkedOrders: 1 });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: guest.id } });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: emailA } });
    expect(order.userId).toBe(user.id);
    expect(user.emailVerified).not.toBeNull();

    const again = await request(app).post("/v1/auth/verify-email").send({ token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe("INVALID_TOKEN");

    const orders = await agentA.get("/v1/me/orders");
    expect(orders.status).toBe(200);
    expect(orders.body.orders.map((o: { id: string }) => o.id)).toContain(guest.id);
  });

  it("reorder rebuilds cart lines and lists unavailable items as skipped", async () => {
    const res = await agentA.post(`/v1/me/orders/${createdOrders[0]}/reorder`);
    expect(res.status).toBe(200);
    expect(res.body.lines).toEqual([
      expect.objectContaining({
        item: { type: "PRODUCT", productSizeId: "p-yarra-0", quantity: 1 },
        name: "Yarra Blush — Standard",
        unitPriceCents: expect.any(Number),
      }),
    ]);
    expect(res.body.skipped).toEqual(["Retired bouquet"]);

    const other = await request(app).post(`/v1/me/orders/${createdOrders[0]}/reorder`);
    expect(other.status).toBe(401);
  });

  it("PATCH /me updates the profile", async () => {
    const res = await agentA.patch("/v1/me").send({ name: "Alice B", phone: "0412 345 678" });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "Alice B", phone: "0412345678", emailVerified: true });
  });

  it("login with a wrong password is 401; unknown email is 401 too", async () => {
    const bad = await request(app).post("/v1/auth/login").send({ email: emailA, password: "wrong password!!" });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("BAD_CREDENTIALS");
    const unknown = await request(app).post("/v1/auth/login").send({ email: `nobody-${run}@example.test`, password: "whatever123" });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.code).toBe("BAD_CREDENTIALS");
  });

  it("forgot/reset password: sets the new password and ends every session", async () => {
    const forgotUnknown = await request(app).post("/v1/auth/forgot-password").send({ email: `nobody-${run}@example.test` });
    expect(forgotUnknown.status).toBe(204);

    const forgot = await request(app).post("/v1/auth/forgot-password").send({ email: emailA });
    expect(forgot.status).toBe(204);
    const token = tokenFromEmail(emailA, "Reset your password");

    const newPassword = "a brand new password";
    const reset = await request(app).post("/v1/auth/reset-password").send({ token, password: newPassword });
    expect(reset.status).toBe(204);

    // The old session cookie no longer works.
    const me = await agentA.get("/v1/me");
    expect(me.body.user).toBeNull();

    const reuse = await request(app).post("/v1/auth/reset-password").send({ token, password: newPassword });
    expect(reuse.status).toBe(400);

    const oldPw = await request(app).post("/v1/auth/login").send({ email: emailA, password: passwordA });
    expect(oldPw.status).toBe(401);
    const login = await agentA.post("/v1/auth/login").send({ email: emailA, password: newPassword });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe(emailA);
    expect((await agentA.get("/v1/me")).body.user.email).toBe(emailA);
  });

  it("addresses are scoped to their owner", async () => {
    const agentB = request.agent(app);
    const reg = await agentB.post("/v1/auth/register").send({ email: emailB, password: "another long password" });
    expect(reg.status).toBe(201);

    const created = await agentA.post("/v1/me/addresses").send({
      label: "Mum's place",
      name: "Mum",
      line1: "5 Chapel St",
      suburb: "Prahran",
      postcode: "3181",
      phone: "03 9123 4567",
    });
    expect(created.status).toBe(201);
    const id = created.body.address.id as string;
    expect(created.body.address).toMatchObject({ label: "Mum's place", postcode: "3181", line2: null });

    const bad = await agentA.post("/v1/me/addresses").send({ name: "X", line1: "1", suburb: "Y", postcode: "2000" });
    expect(bad.status).toBe(400);

    expect((await agentA.get("/v1/me/addresses")).body.addresses).toHaveLength(1);
    expect((await agentB.get("/v1/me/addresses")).body.addresses).toHaveLength(0);
    expect((await agentB.patch(`/v1/me/addresses/${id}`).send({ name: "Hacked" })).status).toBe(404);
    expect((await agentB.delete(`/v1/me/addresses/${id}`)).status).toBe(404);
    expect((await agentB.get("/v1/me/orders")).body.orders).toHaveLength(0);
    expect((await agentB.post(`/v1/me/orders/${createdOrders[0]}/reorder`)).status).toBe(404);

    const patched = await agentA.patch(`/v1/me/addresses/${id}`).send({ line2: "Unit 2" });
    expect(patched.status).toBe(200);
    expect(patched.body.address).toMatchObject({ name: "Mum", line2: "Unit 2" });

    expect((await agentA.delete(`/v1/me/addresses/${id}`)).status).toBe(204);
    expect((await agentA.get("/v1/me/addresses")).body.addresses).toHaveLength(0);
  });

  it("saved designs list is empty and requires login", async () => {
    expect((await request(app).get("/v1/me/designs")).status).toBe(401);
    const res = await agentA.get("/v1/me/designs");
    expect(res.status).toBe(200);
    expect(res.body.designs).toEqual([]);
    expect((await agentA.delete("/v1/me/designs/nope")).status).toBe(404);
  });

  it("logout ends the session", async () => {
    const res = await agentA.post("/v1/auth/logout");
    expect(res.status).toBe(204);
    expect((await agentA.get("/v1/me")).body.user).toBeNull();
  });
});
