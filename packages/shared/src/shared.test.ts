import { describe, expect, it } from "vitest";
import { formatAud, gstFromInclusive } from "./money";
import { discountFor, priceDesign, priceOrder } from "./pricing";
import { validateDesign, type DesignRulesContext } from "./validateDesign";
import type { Design } from "./schemas/design";
import { PostcodeSchema } from "./schemas/cart";

describe("money", () => {
  it("computes GST as 1/11th of an inclusive total", () => {
    expect(gstFromInclusive(11000)).toBe(1000);
    expect(gstFromInclusive(8995)).toBe(818);
  });
  it("formats AUD", () => {
    expect(formatAud(8995)).toBe("$89.95");
  });
});

describe("pricing", () => {
  it("prices a custom design", () => {
    expect(
      priceDesign({ templateBaseCents: 2500, stemPricesCents: [600, 600, 450], wrapCents: 500, ribbonCents: 0 }),
    ).toBe(4650);
  });

  it("rejects non-integer cents", () => {
    expect(() => priceDesign({ templateBaseCents: 10.5, stemPricesCents: [], wrapCents: 0, ribbonCents: 0 })).toThrow();
  });

  it("prices an order with delivery and percent coupon", () => {
    const t = priceOrder([{ unitPriceCents: 8995, quantity: 2 }], 1500, { percentOff: 10 });
    expect(t.subtotalCents).toBe(17990);
    expect(t.discountCents).toBe(1799);
    expect(t.totalCents).toBe(17990 + 1500 - 1799);
    expect(t.gstCents).toBe(Math.round(t.totalCents / 11));
  });

  it("never discounts more than the subtotal", () => {
    expect(discountFor(1000, { amountOffCents: 5000 })).toBe(1000);
  });

  it("ignores coupon under minimum subtotal", () => {
    expect(discountFor(1000, { amountOffCents: 500, minSubtotalCents: 5000 })).toBe(0);
  });
});

describe("validateDesign", () => {
  const ctx: DesignRulesContext = {
    template: {
      id: "t1",
      minStems: 2,
      maxStems: 3,
      slots: [
        { id: "c1", position: [0, 1, 0], normal: [0, 1, 0], ring: "CENTER", accepts: ["FOCAL"] },
        { id: "o1", position: [1, 0, 0], normal: [1, 0, 0], ring: "OUTER", accepts: ["FILLER", "GREENERY"] },
        { id: "o2", position: [-1, 0, 0], normal: [-1, 0, 0], ring: "OUTER", accepts: ["FILLER", "GREENERY"] },
      ],
    },
    flowers: new Map([
      ["rose", { sizeClass: "FOCAL", active: true, stock: 5 }],
      ["gyp", { sizeClass: "FILLER", active: true, stock: 1 }],
    ]),
    wrap: { active: true },
    ribbon: { active: true },
  };
  const base: Design = { version: 1, templateId: "t1", wrapId: "w", ribbonId: "r", placements: [] };

  it("accepts a valid design", () => {
    const d = {
      ...base,
      placements: [
        { slotId: "c1", flowerVariantId: "rose", twist: 0 },
        { slotId: "o1", flowerVariantId: "gyp", twist: 30 },
      ],
    };
    expect(validateDesign(d, ctx)).toEqual([]);
  });

  it("flags wrong size class, duplicate slots, stock and stem count", () => {
    const d = {
      ...base,
      placements: [
        { slotId: "o1", flowerVariantId: "rose", twist: 0 },
        { slotId: "o1", flowerVariantId: "gyp", twist: 0 },
      ],
    };
    const codes = validateDesign(d, ctx).map((i) => i.code);
    expect(codes).toContain("SIZE_NOT_ALLOWED");
    expect(codes).toContain("SLOT_TAKEN");

    const tooFew = { ...base, placements: [{ slotId: "c1", flowerVariantId: "rose", twist: 0 }] };
    expect(validateDesign(tooFew, ctx).map((i) => i.code)).toEqual(["TOO_FEW_STEMS"]);

    const overStock = {
      ...base,
      placements: [
        { slotId: "c1", flowerVariantId: "rose", twist: 0 },
        { slotId: "o1", flowerVariantId: "gyp", twist: 0 },
        { slotId: "o2", flowerVariantId: "gyp", twist: 0 },
      ],
    };
    expect(validateDesign(overStock, ctx).map((i) => i.code)).toEqual(["OUT_OF_STOCK"]);
  });
});

describe("postcode", () => {
  it("accepts Victorian postcodes only", () => {
    expect(PostcodeSchema.safeParse("3121").success).toBe(true);
    expect(PostcodeSchema.safeParse("2000").success).toBe(false);
    expect(PostcodeSchema.safeParse("312").success).toBe(false);
  });
});
