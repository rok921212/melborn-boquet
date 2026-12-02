import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import type { BusinessInfo } from "../emails/templates.js";

export async function getSettings() {
  return prisma.shopSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, businessName: "Bloom Melbourne" },
  });
}

export async function businessInfo(): Promise<BusinessInfo> {
  const s = await getSettings();
  return { businessName: s.businessName, abn: s.abn, address: s.address, phone: s.phone };
}

/** Where shop alerts go: settings first, then the SHOP_EMAIL env var. */
export async function shopAlertEmail(): Promise<string | null> {
  const s = await getSettings();
  return s.shopEmail ?? env.SHOP_EMAIL ?? null;
}
