import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import argon2 from "argon2";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { env } from "./lib/env.js";
import { randomToken } from "./lib/crypto.js";
import { isSafeKey, LOCAL_UPLOAD_DIR, uploadTypeFor } from "./lib/storage.js";
import { isAssetFileUrl } from "./routes/admin/catalogue.js";

// Phase 8 (PROJECT_PLAN_v2 §8.4–8.5): realistic flower asset fields, uploads and the builder catalogue.
// Runs against the seeded database in DATABASE_URL (`pnpm db:seed`).
const app = createApp();
const run = randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, "x");
const adminEmail = `assets-admin-${run}@example.test`;
const adminPassword = randomToken(16);
const typeName = `Test peony ${run}`;
const uploadedKeys: string[] = [];
const createdTypes: string[] = [];
const createdVariants: string[] = [];

const admin = request.agent(app);
const MB = 1024 * 1024;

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
});

afterAll(async () => {
  await prisma.flowerVariant.deleteMany({ where: { id: { in: createdVariants } } });
  await prisma.flowerType.deleteMany({ where: { id: { in: createdTypes } } });
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  for (const key of uploadedKeys) await rm(path.join(LOCAL_UPLOAD_DIR, key), { force: true });
  await prisma.$disconnect();
});

const base = "https://cdn.example.test/flowers/peony";
const fullAssets = {
  lod0Url: `${base}/peony_lod0.glb`,
  lod1Url: `${base}/peony_lod1.glb`,
  lod2Url: "/uploads/models/abc123.glb",
  normalMapUrl: `${base}/peony_normal.ktx2`,
  roughnessMapUrl: `${base}/peony_roughness.ktx2`,
  aoMapUrl: `${base}/peony_ao.ktx2`,
  thicknessMapUrl: `${base}/peony_thickness.ktx2`,
  maskMapUrl: "/models/peony_mask.png",
};

describe("asset URL validation", () => {
  it("accepts absolute http(s) URLs and /uploads/ or /models/ paths with the right extension", () => {
    expect(isAssetFileUrl("https://cdn.example.test/a/rose_lod0.glb", ["glb"])).toBe(true);
    expect(isAssetFileUrl("http://localhost:4000/uploads/models/x_Y-1.glb", ["glb"])).toBe(true);
    expect(isAssetFileUrl("/uploads/models/abc.ktx2", ["ktx2", "png"])).toBe(true);
    expect(isAssetFileUrl("/models/rose_red_albedo.ktx2", ["ktx2"])).toBe(true);
    expect(isAssetFileUrl("https://cdn.example.test/a/rose.glb?v=2", ["glb"])).toBe(true);
  });

  it("rejects other schemes, other paths, traversal and wrong extensions", () => {
    for (const bad of [
      "javascript:alert(1)//x.glb",
      "ftp://example.test/x.glb",
      "data:model/gltf-binary;base64,AAAA.glb",
      "//evil.test/x.glb",
      "/etc/passwd.glb",
      "/uploads/../secret.glb",
      "/uploads//x.glb",
      "uploads/models/x.glb",
      "/uploads/models/x.gltf",
      "/uploads/models/x",
      "https://cdn.example.test/x.png",
      "https://cdn.example.test/has space.glb",
    ]) {
      expect(isAssetFileUrl(bad, ["glb"]), bad).toBe(false);
    }
  });
});

describe("flower-types: 3D asset fields", () => {
  let typeId = "";

  it("creates a type with all eight asset URLs", async () => {
    const res = await admin.post("/v1/admin/flower-types").send({ name: typeName, modelUrl: "/models/peony.glb", ...fullAssets });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    typeId = res.body.item.id;
    createdTypes.push(typeId);
    expect(res.body.item).toMatchObject(fullAssets);
  });

  it("v1 payloads without asset fields still work (all asset URLs null)", async () => {
    const res = await admin.post("/v1/admin/flower-types").send({ name: `${typeName} v1`, modelUrl: "/models/peony.glb" });
    expect(res.status).toBe(201);
    createdTypes.push(res.body.item.id);
    for (const k of Object.keys(fullAssets)) expect(res.body.item[k], k).toBeNull();
  });

  it("PATCH updates only the sent fields; blank or null clears a URL", async () => {
    const res = await admin.patch(`/v1/admin/flower-types/${typeId}`).send({ lod0Url: `${base}/v2/peony_lod0.glb`, aoMapUrl: "", maskMapUrl: null });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.item).toMatchObject({
      ...fullAssets,
      lod0Url: `${base}/v2/peony_lod0.glb`,
      aoMapUrl: null,
      maskMapUrl: null,
      name: typeName,
    });
  });

  it("rejects invalid asset URLs", async () => {
    const cases: Record<string, string> = {
      lod0Url: "javascript:alert(1)",
      lod1Url: `${base}/peony_lod1.ktx2`, // a texture where a model belongs
      lod2Url: "/etc/peony.glb",
      normalMapUrl: `${base}/peony_normal.glb`, // a model where a texture belongs
      thicknessMapUrl: "/uploads/../x.ktx2",
    };
    for (const [field, value] of Object.entries(cases)) {
      const res = await admin.patch(`/v1/admin/flower-types/${typeId}`).send({ [field]: value });
      expect(res.status, `${field}=${value}`).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION");
    }
    const create = await admin.post("/v1/admin/flower-types").send({ name: `${typeName} bad`, modelUrl: "/models/x.glb", lod0Url: "nope.glb" });
    expect(create.status).toBe(400);
  });
});

describe("flowers: albedoUrl + hueShiftDeg", () => {
  let typeId = "";
  let variantId = "";

  beforeAll(async () => {
    const t = await prisma.flowerType.create({ data: { name: `${typeName} variants`, modelUrl: "/models/peony.glb", ...fullAssets } });
    typeId = t.id;
    createdTypes.push(t.id);
  });

  const variant = () => ({
    flowerTypeId: typeId,
    colourName: "Coral",
    colourHex: "#f88379",
    sizeClass: "FOCAL",
    priceCents: 900,
    stock: 5,
  });

  it("creates a variant with an albedo texture", async () => {
    const res = await admin.post("/v1/admin/flowers").send({ ...variant(), albedoUrl: `${base}/peony_coral_albedo.ktx2` });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    variantId = res.body.item.id;
    createdVariants.push(variantId);
    expect(res.body.item).toMatchObject({ albedoUrl: `${base}/peony_coral_albedo.ktx2`, hueShiftDeg: null });
  });

  it("sets and clears a hue shift within -180..180", async () => {
    const set = await admin.patch(`/v1/admin/flowers/${variantId}`).send({ hueShiftDeg: -35 });
    expect(set.status).toBe(200);
    expect(set.body.item).toMatchObject({ hueShiftDeg: -35, albedoUrl: `${base}/peony_coral_albedo.ktx2` });
    for (const edge of [-180, 180]) {
      expect((await admin.patch(`/v1/admin/flowers/${variantId}`).send({ hueShiftDeg: edge })).status).toBe(200);
    }
    const cleared = await admin.patch(`/v1/admin/flowers/${variantId}`).send({ hueShiftDeg: null, albedoUrl: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.item).toMatchObject({ hueShiftDeg: null, albedoUrl: null });
  });

  it("rejects out-of-range or fractional hue shifts and bad albedo URLs", async () => {
    for (const hueShiftDeg of [181, -181, 12.5, "30"]) {
      const res = await admin.patch(`/v1/admin/flowers/${variantId}`).send({ hueShiftDeg });
      expect(res.status, String(hueShiftDeg)).toBe(400);
    }
    for (const albedoUrl of ["ftp://x.test/a.ktx2", `${base}/a.glb`, "/static/a.png"]) {
      const res = await admin.patch(`/v1/admin/flowers/${variantId}`).send({ albedoUrl });
      expect(res.status, albedoUrl).toBe(400);
    }
  });

  it("GET /builder/catalogue returns the assets for the variant", async () => {
    await admin.patch(`/v1/admin/flowers/${variantId}`).send({ albedoUrl: `${base}/peony_coral_albedo.ktx2`, hueShiftDeg: 20 });
    const res = await request(app).get("/v1/builder/catalogue");
    expect(res.status).toBe(200);
    const flower = res.body.flowers.find((f: { id: string }) => f.id === variantId);
    expect(flower).toBeDefined();
    expect(flower.assets).toEqual({ ...fullAssets, albedoUrl: `${base}/peony_coral_albedo.ktx2`, hueShiftDeg: 20 });
    // Seeded v1 flowers keep working: every asset field present, null until uploaded.
    const seeded = res.body.flowers.find((f: { id: string }) => f.id === "rose-red");
    if (seeded) expect(Object.keys(seeded.assets).sort()).toEqual([...Object.keys(fullAssets), "albedoUrl", "hueShiftDeg"].sort());
  });
});

describe("uploads: models folder", () => {
  it("per-folder rules: models takes glb/ktx2/png/webp up to 8 MB; other folders keep their limits", () => {
    expect(uploadTypeFor("models", "model/gltf-binary")).toEqual({ ext: "glb", maxBytes: 8 * MB });
    expect(uploadTypeFor("models", "image/ktx2")).toEqual({ ext: "ktx2", maxBytes: 8 * MB });
    expect(uploadTypeFor("models", "image/png")?.maxBytes).toBe(8 * MB);
    expect(uploadTypeFor("models", "image/webp")?.maxBytes).toBe(8 * MB);
    expect(uploadTypeFor("templates", "model/gltf-binary")).toEqual({ ext: "glb", maxBytes: 3 * MB });
    expect(uploadTypeFor("products", "image/png")?.maxBytes).toBe(5 * MB);
    expect(uploadTypeFor("products", "image/ktx2")).toBeUndefined();
    expect(uploadTypeFor("models", "toString")).toBeUndefined();
    expect(isSafeKey("models/abcDEF_12-3.ktx2")).toBe(true);
    expect(isSafeKey("models/../x.ktx2")).toBe(false);
    expect(isSafeKey("models/x.ktx")).toBe(false);
  });

  it("issues a ktx2 upload in models but not in products", async () => {
    const ok = await admin.post("/v1/admin/uploads").send({ contentType: "image/ktx2", folder: "models" });
    expect(ok.status).toBe(200);
    expect(ok.body.key).toMatch(/^models\/[A-Za-z0-9_-]+\.ktx2$/);
    expect(ok.body.maxBytes).toBe(8 * MB);
    const glb = await admin.post("/v1/admin/uploads").send({ contentType: "model/gltf-binary", folder: "models" });
    expect(glb.body.maxBytes).toBe(8 * MB);
    const tpl = await admin.post("/v1/admin/uploads").send({ contentType: "model/gltf-binary", folder: "templates" });
    expect(tpl.body.maxBytes).toBe(3 * MB);

    const wrongFolder = await admin.post("/v1/admin/uploads").send({ contentType: "image/ktx2", folder: "products" });
    expect(wrongFolder.status).toBe(400);
    expect(wrongFolder.body.error.code).toBe("VALIDATION");
    const unknown = await admin.post("/v1/admin/uploads").send({ contentType: "application/zip", folder: "models" });
    expect(unknown.status).toBe(400);
    expect((await request(app).post("/v1/admin/uploads").send({ contentType: "image/ktx2", folder: "models" })).status).toBe(401);
  });

  it("local mode: PUT a ktx2, enforce content type and the 8 MB limit", async () => {
    if (env.STORAGE_BUCKET) return; // S3 mode: the browser PUTs straight to the bucket
    const ticket = await admin.post("/v1/admin/uploads").send({ contentType: "image/ktx2", folder: "models" });
    const url = new URL(ticket.body.uploadUrl);
    uploadedKeys.push(ticket.body.key);
    expect((await admin.put(url.pathname).set("Content-Type", "image/png").send(Buffer.from("x"))).status).toBe(415);
    // KTX2 file identifier «KTX 20»\r\n\x1A\n
    const ktx2 = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ok = await admin.put(url.pathname).set("Content-Type", "image/ktx2").send(ktx2);
    expect(ok.status).toBe(200);
    expect(ok.body.publicUrl).toBe(ticket.body.publicUrl);
    expect(ok.body.publicUrl).toMatch(/\/uploads\/models\/[A-Za-z0-9_-]+\.ktx2$/);
    const served = await request(app).get(new URL(ok.body.publicUrl).pathname);
    expect(served.status).toBe(200);

    // A glb between the old 3 MB and the new 8 MB limit is accepted in models…
    const big = await admin.post("/v1/admin/uploads").send({ contentType: "model/gltf-binary", folder: "models" });
    uploadedKeys.push(big.body.key);
    const fourMb = await admin.put(new URL(big.body.uploadUrl).pathname).set("Content-Type", "model/gltf-binary").send(Buffer.alloc(4 * MB, 1));
    expect(fourMb.status).toBe(200);

    // …but more than 8 MB is rejected.
    const huge = await admin.post("/v1/admin/uploads").send({ contentType: "model/gltf-binary", folder: "models" });
    const tooLarge = await admin.put(new URL(huge.body.uploadUrl).pathname).set("Content-Type", "model/gltf-binary").send(Buffer.alloc(8 * MB + 1, 1));
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error.code).toBe("TOO_LARGE");

    // Templates keep the 3 MB glb limit.
    const tpl = await admin.post("/v1/admin/uploads").send({ contentType: "model/gltf-binary", folder: "templates" });
    const tplTooLarge = await admin.put(new URL(tpl.body.uploadUrl).pathname).set("Content-Type", "model/gltf-binary").send(Buffer.alloc(3 * MB + 1, 1));
    expect(tplTooLarge.status).toBe(413);
  });
});
