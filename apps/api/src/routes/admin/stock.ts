import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { parseBody } from "../../middleware/validate.js";
import { db } from "./crud.js";

export const adminStockRouter = Router();

adminStockRouter.get("/stock", async (_req, res) => {
  const [flowers, sizes, addons] = await Promise.all([
    prisma.flowerVariant.findMany({ include: { flowerType: true }, orderBy: [{ flowerTypeId: "asc" }, { colourName: "asc" }] }),
    prisma.productSize.findMany({ include: { product: true }, orderBy: [{ productId: "asc" }, { sortOrder: "asc" }] }),
    prisma.addon.findMany({ orderBy: { name: "asc" } }),
  ]);
  res.json({
    flowers: flowers.map((f) => ({
      id: f.id,
      name: `${f.flowerType.name} (${f.colourName})`,
      flowerType: f.flowerType.name,
      colourName: f.colourName,
      stock: f.stock,
      lowStockAt: f.lowStockAt,
      active: f.active,
    })),
    productSizes: sizes.map((s) => ({
      id: s.id,
      productId: s.productId,
      productName: s.product.name,
      name: s.name,
      stock: s.stock,
      active: s.product.active,
    })),
    addons: addons.map((a) => ({ id: a.id, name: a.name, stock: a.stock, active: a.active })),
  });
});

const Qty = z.number().int().min(0).max(1_000_000);
const Id = z.string().min(1).max(64);
const StockPatch = z.object({
  flowers: z.array(z.object({ id: Id, stock: Qty, lowStockAt: Qty.optional() })).max(1000).optional(),
  productSizes: z.array(z.object({ id: Id, stock: Qty.nullable() })).max(1000).optional(),
  addons: z.array(z.object({ id: Id, stock: Qty.nullable() })).max(1000).optional(),
});

/** Bulk edit: all rows change or none do (an unknown id → 404). */
adminStockRouter.patch("/stock", async (req, res) => {
  const body = parseBody(StockPatch, req);
  await db(
    prisma.$transaction([
      ...(body.flowers ?? []).map((f) =>
        prisma.flowerVariant.update({
          where: { id: f.id },
          data: { stock: f.stock, ...(f.lowStockAt !== undefined ? { lowStockAt: f.lowStockAt } : {}) },
        }),
      ),
      ...(body.productSizes ?? []).map((s) => prisma.productSize.update({ where: { id: s.id }, data: { stock: s.stock } })),
      ...(body.addons ?? []).map((a) => prisma.addon.update({ where: { id: a.id }, data: { stock: a.stock } })),
    ]),
  );
  res.status(204).end();
});
