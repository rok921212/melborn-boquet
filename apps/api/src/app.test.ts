import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";

// Runs against the database in DATABASE_URL (seeded with `pnpm db:seed`).
const app = createApp();

afterAll(() => prisma.$disconnect());

describe("API", () => {
  it("GET /health", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it("GET /v1/products lists seeded products with from-price", async () => {
    const res = await request(app).get("/v1/products");
    expect(res.status).toBe(200);
    expect(res.body.products.length).toBeGreaterThanOrEqual(3);
    const p = res.body.products[0];
    expect(p.fromPriceCents).toBe(Math.min(...p.sizes.map((s: { priceCents: number }) => s.priceCents)));
  });

  it("filters by occasion", async () => {
    const res = await request(app).get("/v1/products?occasion=Valentine's");
    expect(res.status).toBe(200);
    expect(res.body.products.every((p: { occasions: string[] }) => p.occasions.includes("Valentine's"))).toBe(true);
  });

  it("GET /v1/products/:slug returns 404 for unknown slug", async () => {
    const res = await request(app).get("/v1/products/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("GET /v1/builder/catalogue returns a template with slots", async () => {
    const res = await request(app).get("/v1/builder/catalogue");
    expect(res.status).toBe(200);
    expect(res.body.templates[0].slots.length).toBe(res.body.templates[0].maxStems);
    expect(res.body.flowers.length).toBe(8);
  });

  it("GET /v1/delivery/check", async () => {
    const ok = await request(app).get("/v1/delivery/check?postcode=3121");
    expect(ok.body).toMatchObject({ delivers: true, feeCents: 1200 });
    const no = await request(app).get("/v1/delivery/check?postcode=3999");
    expect(no.body).toEqual({ delivers: false, postcode: "3999" });
    const bad = await request(app).get("/v1/delivery/check?postcode=abc");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("VALIDATION");
  });
});
