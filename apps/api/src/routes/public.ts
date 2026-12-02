import { Router } from "express";
import { devPaymentsEnabled, stripeEnabled } from "../lib/env.js";
import { prisma } from "../lib/prisma.js";

export const publicRouter = Router();

publicRouter.get("/addons", async (_req, res) => {
  const rows = await prisma.addon.findMany({ where: { active: true }, orderBy: { priceCents: "asc" } });
  res.json({
    addons: rows.map((a) => ({
      id: a.id,
      name: a.name,
      image: a.image,
      priceCents: a.priceCents,
      inStock: a.stock === null || a.stock > 0,
    })),
  });
});

/** What the web app needs to know about the payment setup. */
publicRouter.get("/config", (_req, res) => {
  res.json({ devPayments: devPaymentsEnabled(), stripe: stripeEnabled() });
});
