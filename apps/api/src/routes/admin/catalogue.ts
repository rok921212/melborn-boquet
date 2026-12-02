import { Router } from "express";
import { z } from "zod";
import { SizeClassSchema, SlotListSchema } from "@bloom/shared";
import { prisma } from "../../lib/prisma.js";
import { notFound } from "../../lib/errors.js";
import { parseBody } from "../../middleware/validate.js";
import { AssetUrl, Cents, crud, db, HexColour, IdParam, invalid } from "./crud.js";

export const adminCatalogueRouter = Router();

// ---------------------------------------------------------------- Products (with sizes)

const Tag = z.string().trim().min(1).max(40);
const SizeInput = z.object({
  id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(60),
  priceCents: Cents.min(1),
  stock: z.number().int().min(0).nullable().default(null),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});

const ProductFields = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes")
    .max(120),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(5000).default(""),
  images: z.array(AssetUrl).max(20).default([]),
  occasions: z.array(Tag).max(20).default([]),
  colours: z.array(Tag).max(20).default([]),
  flowerTypes: z.array(Tag).max(20).default([]),
  featured: z.boolean().default(false),
  active: z.boolean().default(true),
});
const ProductCreate = ProductFields.extend({ sizes: z.array(SizeInput).min(1).max(10) });
// Partial without defaults, so a PATCH only touches the fields it sends.
const ProductPatch = z.object({
  slug: ProductFields.shape.slug.optional(),
  name: ProductFields.shape.name.optional(),
  description: z.string().trim().max(5000).optional(),
  images: z.array(AssetUrl).max(20).optional(),
  occasions: z.array(Tag).max(20).optional(),
  colours: z.array(Tag).max(20).optional(),
  flowerTypes: z.array(Tag).max(20).optional(),
  featured: z.boolean().optional(),
  active: z.boolean().optional(),
  sizes: z.array(SizeInput).min(1).max(10).optional(),
});

const productInclude = { sizes: { orderBy: { sortOrder: "asc" as const } } };

adminCatalogueRouter.get("/products", async (_req, res) => {
  const items = await prisma.product.findMany({ include: productInclude, orderBy: { createdAt: "desc" } });
  res.json({ items });
});

adminCatalogueRouter.post("/products", async (req, res) => {
  const { sizes, ...data } = parseBody(ProductCreate, req);
  const item = await db(
    prisma.product.create({
      data: { ...data, sizes: { create: sizes.map(({ id: _id, ...s }) => s) } },
      include: productInclude,
    }),
  );
  res.status(201).json({ item });
});

adminCatalogueRouter.patch("/products/:id", async (req, res) => {
  const id = IdParam.parse(req.params.id);
  const { sizes, ...data } = parseBody(ProductPatch, req);
  const item = await db(
    prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({ where: { id }, include: { sizes: true } });
      if (!existing) throw notFound("Product");
      await tx.product.update({ where: { id }, data });
      if (sizes) {
        // Replace the list, keeping ids of sizes that are sent back (so carts keep working).
        const keep = new Set(existing.sizes.map((s) => s.id));
        const kept = sizes.filter((s) => s.id && keep.has(s.id)).map((s) => s.id!);
        await tx.productSize.deleteMany({ where: { productId: id, id: { notIn: kept } } });
        for (const { id: sizeId, ...s } of sizes) {
          if (sizeId && keep.has(sizeId)) await tx.productSize.update({ where: { id: sizeId }, data: s });
          else await tx.productSize.create({ data: { ...s, productId: id } });
        }
      }
      return tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
    }),
  );
  res.json({ item });
});

adminCatalogueRouter.delete("/products/:id", async (req, res) => {
  const id = IdParam.parse(req.params.id);
  await db(prisma.product.update({ where: { id }, data: { active: false } }));
  res.status(204).end();
});

// ---------------------------------------------------------------- Builder catalogue

/**
 * Phase 8 asset URLs (PROJECT_PLAN_v2 §8.4–8.5): an absolute http(s) URL (S3/R2/CDN or the API's
 * /uploads), or a site path under /uploads/ or /models/, ending in one of the allowed extensions.
 */
export function isAssetFileUrl(value: string, exts: readonly string[]): boolean {
  let pathname: string;
  if (/^https?:\/\//i.test(value)) {
    if (/\s/.test(value)) return false;
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") return false;
      pathname = url.pathname;
    } catch {
      return false;
    }
  } else {
    if (!/^\/(uploads|models)\/[A-Za-z0-9._/-]+$/.test(value) || value.includes("..") || value.includes("//")) return false;
    pathname = value;
  }
  const ext = pathname.toLowerCase().split(".").pop() ?? "";
  return pathname.includes(".") && exts.includes(ext);
}

const MODEL_EXTS = ["glb"] as const;
const TEXTURE_EXTS = ["ktx2", "png", "webp", "jpg", "jpeg"] as const;

/** Optional asset URL field: blank → null, otherwise validated against the extensions. */
const assetFile = (exts: readonly string[], kind: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v),
    z
      .string()
      .max(500)
      .refine(
        (s) => isAssetFileUrl(s, exts),
        `Use an absolute http(s) URL or a /uploads/… path to a ${kind} (${exts.map((e) => "." + e).join(", ")})`,
      )
      .nullable()
      .optional(),
  );
const ModelFile = () => assetFile(MODEL_EXTS, ".glb model");
const TextureFile = () => assetFile(TEXTURE_EXTS, "texture");

export const FlowerTypeAssetFields = {
  lod0Url: ModelFile(),
  lod1Url: ModelFile(),
  lod2Url: ModelFile(),
  normalMapUrl: TextureFile(),
  roughnessMapUrl: TextureFile(),
  aoMapUrl: TextureFile(),
  thicknessMapUrl: TextureFile(),
  maskMapUrl: TextureFile(),
};

crud(adminCatalogueRouter, {
  path: "flower-types",
  model: prisma.flowerType,
  schema: z.object({
    name: z.string().trim().min(1).max(60),
    modelUrl: AssetUrl,
    ...FlowerTypeAssetFields,
  }),
  orderBy: { name: "asc" },
});

crud(adminCatalogueRouter, {
  path: "flowers",
  model: prisma.flowerVariant,
  schema: z.object({
    flowerTypeId: z.string().min(1).max(64),
    colourName: z.string().trim().min(1).max(60),
    colourHex: HexColour,
    sizeClass: SizeClassSchema,
    priceCents: Cents,
    stock: z.number().int().min(0).max(1_000_000).default(0),
    lowStockAt: z.number().int().min(0).max(1_000_000).default(10),
    active: z.boolean().default(true),
    // Per-colour albedo texture, or a hue shift of the type's base albedo through the mask (§8.4).
    albedoUrl: TextureFile(),
    hueShiftDeg: z.number().int().min(-180).max(180).nullable().optional(),
  }),
  softDelete: true,
  include: { flowerType: { select: { id: true, name: true } } },
  orderBy: [{ flowerTypeId: "asc" }, { colourName: "asc" }],
});

crud(adminCatalogueRouter, {
  path: "templates",
  model: prisma.bouquetTemplate,
  schema: z.object({
    name: z.string().trim().min(1).max(80),
    baseModelUrl: AssetUrl,
    slots: SlotListSchema,
    minStems: z.number().int().min(1).max(500),
    maxStems: z.number().int().min(1).max(500),
    basePriceCents: Cents,
    active: z.boolean().default(true),
  }),
  softDelete: true,
  orderBy: { name: "asc" },
  validate: (t) => {
    const slots = SlotListSchema.safeParse(t.slots);
    if (!slots.success) throw invalid("Template slots are invalid", "slots");
    const min = t.minStems as number;
    const max = t.maxStems as number;
    if (max > slots.data.length) throw invalid(`maxStems can't exceed the number of slots (${slots.data.length})`, "maxStems");
    if (min > max) throw invalid("minStems can't exceed maxStems", "minStems");
  },
});

const optionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  colourHex: HexColour,
  priceCents: Cents.default(0),
  active: z.boolean().default(true),
});

crud(adminCatalogueRouter, {
  path: "wraps",
  model: prisma.wrapOption,
  schema: optionSchema.extend({ textureUrl: AssetUrl.nullable().optional() }),
  softDelete: true,
  orderBy: { priceCents: "asc" },
});

crud(adminCatalogueRouter, {
  path: "ribbons",
  model: prisma.ribbonOption,
  schema: optionSchema,
  softDelete: true,
  orderBy: { priceCents: "asc" },
});

crud(adminCatalogueRouter, {
  path: "addons",
  model: prisma.addon,
  schema: z.object({
    name: z.string().trim().min(1).max(80),
    image: AssetUrl.nullable().optional(),
    priceCents: Cents.min(1),
    stock: z.number().int().min(0).max(1_000_000).nullable().default(null),
    active: z.boolean().default(true),
  }),
  softDelete: true,
  orderBy: { name: "asc" },
});
