import {
  DesignSchema,
  discountFor,
  priceOrder,
  type CartItem,
  type CouponRule,
  type QuoteDto,
  type QuoteLineDto,
} from "@bloom/shared";
import { prisma } from "../lib/prisma.js";
import { findZone } from "./delivery.js";
import { priceAndValidateDesign } from "./designs.js";
import type { DeliveryZone, Prisma } from "../generated/prisma/client.js";

type Db = Prisma.TransactionClient | typeof prisma;

export interface ResolvedLine extends QuoteLineDto {
  issue?: string;
  productSizeId?: string;
  designId?: string;
  addonId?: string;
  dataSnapshot?: Prisma.InputJsonValue;
}

export interface StockNeeds {
  flowers: Map<string, number>;
  productSizes: Map<string, number>;
  addons: Map<string, number>;
}

const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);

/** Turns cart items into priced lines using live catalogue data. */
export async function resolveCart(items: CartItem[], db: Db = prisma): Promise<{ lines: ResolvedLine[]; needs: StockNeeds }> {
  const needs: StockNeeds = { flowers: new Map(), productSizes: new Map(), addons: new Map() };
  const lines: ResolvedLine[] = [];

  for (const item of items) {
    if (item.type === "PRODUCT") {
      const size = await db.productSize.findUnique({ where: { id: item.productSizeId }, include: { product: true } });
      const ok = !!size && size.product.active && (size.stock === null || size.stock >= item.quantity);
      lines.push({
        type: "PRODUCT",
        refId: item.productSizeId,
        productSizeId: item.productSizeId,
        name: size ? `${size.product.name} — ${size.name}` : "Unavailable bouquet",
        unitPriceCents: size?.priceCents ?? 0,
        quantity: item.quantity,
        lineTotalCents: (size?.priceCents ?? 0) * item.quantity,
        available: ok,
        issue: ok ? undefined : size ? `${size.product.name} (${size.name}) is sold out` : "A bouquet in your cart is no longer available",
      });
      if (size?.stock !== null && size) add(needs.productSizes, size.id, item.quantity);
    } else if (item.type === "ADDON") {
      const addon = await db.addon.findUnique({ where: { id: item.addonId } });
      const ok = !!addon && addon.active && (addon.stock === null || addon.stock >= item.quantity);
      lines.push({
        type: "ADDON",
        refId: item.addonId,
        addonId: item.addonId,
        name: addon?.name ?? "Unavailable add-on",
        unitPriceCents: addon?.priceCents ?? 0,
        quantity: item.quantity,
        lineTotalCents: (addon?.priceCents ?? 0) * item.quantity,
        available: ok,
        issue: ok ? undefined : `${addon?.name ?? "An add-on"} is not available`,
      });
      if (addon && addon.stock !== null) add(needs.addons, addon.id, item.quantity);
    } else {
      const row = await db.design.findUnique({ where: { id: item.designId } });
      const parsed = row ? DesignSchema.safeParse(row.data) : null;
      if (!row || !parsed?.success) {
        lines.push({
          type: "CUSTOM_DESIGN",
          refId: item.designId,
          designId: item.designId,
          name: "Custom bouquet",
          unitPriceCents: 0,
          quantity: item.quantity,
          lineTotalCents: 0,
          available: false,
          issue: "A custom bouquet in your cart could not be found",
        });
        continue;
      }
      const priced = await priceAndValidateDesign(parsed.data, db);
      for (const [id, n] of priced.stems) add(needs.flowers, id, n * item.quantity);
      lines.push({
        type: "CUSTOM_DESIGN",
        refId: row.id,
        designId: row.id,
        name: `Custom bouquet — ${priced.templateName} (${parsed.data.placements.length} stems)`,
        unitPriceCents: priced.priceCents,
        quantity: item.quantity,
        lineTotalCents: priced.priceCents * item.quantity,
        available: priced.issues.length === 0,
        issue: priced.issues[0]?.message,
        dataSnapshot: { design: parsed.data, templateName: priced.templateName, flowerNames: priced.flowerNames },
      });
    }
  }

  // Stock across lines (e.g. the same flower in two designs).
  if (needs.flowers.size) {
    const rows = await db.flowerVariant.findMany({ where: { id: { in: [...needs.flowers.keys()] } } });
    const short = rows.filter((r) => r.stock < (needs.flowers.get(r.id) ?? 0));
    if (short.length) {
      for (const l of lines) {
        if (l.type === "CUSTOM_DESIGN" && l.available) {
          l.available = false;
          l.issue = "We don't have enough stems in stock for your custom bouquets";
        }
      }
    }
  }
  return { lines, needs };
}

export interface CouponCheck {
  rule: CouponRule | null;
  code: string;
  valid: boolean;
  message?: string;
}

export async function checkCoupon(code: string | undefined, subtotalCents: number, db: Db = prisma): Promise<CouponCheck | null> {
  if (!code) return null;
  const normalized = code.trim().toUpperCase();
  const c = await db.coupon.findUnique({ where: { code: normalized } });
  const fail = (message: string): CouponCheck => ({ rule: null, code: normalized, valid: false, message });
  if (!c || !c.active) return fail("That code isn't valid");
  if (c.expiresAt && c.expiresAt < new Date()) return fail("That code has expired");
  if (c.maxUses !== null && c.uses >= c.maxUses) return fail("That code has been fully used");
  if (c.minSubtotalCents && subtotalCents < c.minSubtotalCents) {
    return fail(`Spend at least $${(c.minSubtotalCents / 100).toFixed(2)} to use this code`);
  }
  const rule = { percentOff: c.percentOff, amountOffCents: c.amountOffCents, minSubtotalCents: c.minSubtotalCents };
  if (discountFor(subtotalCents, rule) === 0) return fail("That code doesn't apply to this order");
  return { rule, code: normalized, valid: true };
}

export interface QuoteInput {
  items: CartItem[];
  postcode?: string;
  couponCode?: string;
  /** Adds the peak-day surcharge when known. */
  peakSurchargeCents?: number;
  /**
   * Zone already resolved from a drop-off pin (services/geo.ts resolveZone). When the key is present
   * it replaces the postcode lookup; null means the pin is outside every zone.
   */
  zoneOverride?: DeliveryZone | null;
}

export interface FullQuote extends QuoteDto {
  resolved: ResolvedLine[];
  needs: StockNeeds;
  zoneName?: string;
  zoneId?: string;
  couponCodeApplied: string | null;
}

export async function buildQuote(input: QuoteInput, db: Db = prisma): Promise<FullQuote> {
  const { lines, needs } = await resolveCart(input.items, db);
  const issues = lines.flatMap((l) => (l.issue ? [l.issue] : []));

  let deliveryFeeCents = 0;
  let delivery: QuoteDto["delivery"] = null;
  let zoneName: string | undefined;
  let zoneId: string | undefined;
  const pinned = input.zoneOverride !== undefined;
  if (input.postcode || pinned) {
    const zone = pinned ? input.zoneOverride : await findZone(input.postcode!, db);
    delivery = { postcode: input.postcode ?? "", delivers: !!zone, zoneName: zone?.name };
    if (zone) {
      deliveryFeeCents = zone.feeCents + (input.peakSurchargeCents ?? 0);
      zoneName = zone.name;
      zoneId = zone.id;
    } else if (pinned) issues.push("That drop-off pin is outside our delivery area");
    else issues.push(`We don't deliver to ${input.postcode} yet`);
  }

  const priced = lines.map((l) => ({ unitPriceCents: l.unitPriceCents, quantity: l.quantity }));
  const subtotal = priced.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  const coupon = await checkCoupon(input.couponCode, subtotal, db);
  const totals = priceOrder(priced, deliveryFeeCents, coupon?.valid ? coupon.rule : null);

  return {
    lines: lines.map(({ type, refId, name, unitPriceCents, quantity, lineTotalCents, available }) => ({
      type,
      refId,
      name,
      unitPriceCents,
      quantity,
      lineTotalCents,
      available,
    })),
    ...totals,
    delivery,
    coupon: coupon ? { code: coupon.code, valid: coupon.valid, message: coupon.message } : null,
    issues,
    resolved: lines,
    needs,
    zoneName,
    zoneId,
    couponCodeApplied: coupon?.valid ? coupon.code : null,
  };
}
