import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { getSettings } from "../../services/settings.js";
import { parseBody } from "../../middleware/validate.js";
import { HhMm } from "./crud.js";

export const adminSettingsRouter = Router();

/** Optional text: empty string clears it. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v === "" ? null : v));

const SettingsPatch = z.object({
  businessName: z.string().trim().min(1).max(120).optional(),
  abn: z
    .string()
    .transform((s) => s.replace(/\s/g, ""))
    .pipe(z.string().regex(/^(\d{11})?$/, "ABN must be 11 digits"))
    .nullable()
    .transform((v) => (v === "" ? null : v))
    .optional(),
  address: text(300).optional(),
  emailFrom: text(200).optional(),
  sameDayCutoff: HhMm.optional(),
  maxDaysAhead: z.number().int().min(1).max(365).optional(),
  phone: text(40).optional(),
  shopEmail: z
    .union([z.literal(""), z.email().max(200)])
    .nullable()
    .transform((v) => (v === "" ? null : v))
    .optional(),
  openingHours: text(1000).optional(),
});

adminSettingsRouter.get("/settings", async (_req, res) => {
  res.json({ settings: await getSettings() });
});

adminSettingsRouter.patch("/settings", async (req, res) => {
  const data = parseBody(SettingsPatch, req);
  await getSettings(); // make sure the row exists
  const settings = await prisma.shopSettings.update({ where: { id: 1 }, data });
  res.json({ settings });
});
