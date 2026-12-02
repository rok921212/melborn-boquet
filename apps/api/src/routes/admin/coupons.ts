import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { Cents, crud, invalid } from "./crud.js";

export const adminCouponsRouter = Router();

crud(adminCouponsRouter, {
  path: "coupons",
  model: prisma.coupon,
  schema: z.object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,40}$/, "Use 3–40 letters, numbers, dashes or underscores"),
    percentOff: z.number().int().min(1).max(100).nullable().optional(),
    amountOffCents: Cents.min(1).nullable().optional(),
    minSubtotalCents: Cents.nullable().optional(),
    expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    active: z.boolean().default(true),
  }),
  softDelete: true,
  orderBy: { code: "asc" },
  validate: (c) => {
    const hasPct = c.percentOff != null;
    const hasAmt = c.amountOffCents != null;
    if (hasPct === hasAmt) throw invalid("Set exactly one of percentOff or amountOffCents", "percentOff");
  },
  toData: (d) => (typeof d.expiresAt === "string" ? { ...d, expiresAt: new Date(d.expiresAt) } : d),
});
