import { assertCents, gstFromInclusive } from "./money";

/** Pure price calculations. Web uses these for previews; the API is the source of truth. */

export interface DesignPriceInput {
  templateBaseCents: number;
  stemPricesCents: number[]; // one entry per placed stem
  wrapCents: number;
  ribbonCents: number;
}

export function priceDesign(input: DesignPriceInput): number {
  const parts = [
    input.templateBaseCents,
    input.wrapCents,
    input.ribbonCents,
    ...input.stemPricesCents,
  ];
  parts.forEach((p) => assertCents(p, "design price part"));
  return parts.reduce((a, b) => a + b, 0);
}

export interface LineInput {
  unitPriceCents: number;
  quantity: number;
}

export interface CouponRule {
  percentOff?: number | null;
  amountOffCents?: number | null;
  minSubtotalCents?: number | null;
}

export interface OrderTotals {
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  gstCents: number;
}

/** Discount applies to the subtotal only (never to delivery) and never exceeds it. */
export function discountFor(subtotalCents: number, coupon?: CouponRule | null): number {
  if (!coupon) return 0;
  if (coupon.minSubtotalCents && subtotalCents < coupon.minSubtotalCents) return 0;
  let d = 0;
  if (coupon.percentOff) d = Math.round((subtotalCents * coupon.percentOff) / 100);
  else if (coupon.amountOffCents) d = coupon.amountOffCents;
  return Math.max(0, Math.min(d, subtotalCents));
}

export function priceOrder(
  lines: LineInput[],
  deliveryFeeCents: number,
  coupon?: CouponRule | null,
): OrderTotals {
  assertCents(deliveryFeeCents, "delivery fee");
  const subtotalCents = lines.reduce((sum, l) => {
    assertCents(l.unitPriceCents, "unit price");
    if (!Number.isInteger(l.quantity) || l.quantity < 1) throw new Error("quantity must be >= 1");
    return sum + l.unitPriceCents * l.quantity;
  }, 0);
  const discountCents = discountFor(subtotalCents, coupon);
  const totalCents = subtotalCents + deliveryFeeCents - discountCents;
  return {
    subtotalCents,
    deliveryFeeCents,
    discountCents,
    totalCents,
    gstCents: gstFromInclusive(totalCents),
  };
}
