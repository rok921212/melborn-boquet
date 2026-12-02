import type { Design, Placement } from "./schemas/design";
import type { SizeClass, Slot } from "./schemas/template";
import { priceDesign } from "./pricing";

export interface BuilderFlower {
  id: string;
  sizeClass: SizeClass;
  priceCents: number;
  inStock: boolean;
}

export interface BuilderTemplate {
  id: string;
  slots: Slot[];
  minStems: number;
  maxStems: number;
  basePriceCents: number;
}

/** Deterministic PRNG so "Surprise me" can be tested. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomTwist(rng: () => number = Math.random): number {
  return Math.round(rng() * 360);
}

/** Free slots that accept a flower of this size class. */
export function validSlotsFor(template: BuilderTemplate, placements: Placement[], sizeClass: SizeClass): Slot[] {
  const used = new Set(placements.map((p) => p.slotId));
  return template.slots.filter((s) => !used.has(s.id) && s.accepts.includes(sizeClass));
}

/**
 * Fills every slot with a random in-stock flower it accepts, using a small palette
 * (one or two flowers per size class) so the result looks designed, not random.
 */
export function surpriseMe(
  template: BuilderTemplate,
  flowers: BuilderFlower[],
  stockLeft: Map<string, number> | null,
  rng: () => number = Math.random,
): Placement[] {
  const available = flowers.filter((f) => f.inStock);
  const pick = <T,>(arr: T[]): T | undefined => arr[Math.floor(rng() * arr.length)];

  const palette = new Map<SizeClass, BuilderFlower[]>();
  for (const sc of ["FOCAL", "MEDIUM", "SMALL", "FILLER", "GREENERY"] as SizeClass[]) {
    const options = available.filter((f) => f.sizeClass === sc);
    const chosen: BuilderFlower[] = [];
    const first = pick(options);
    if (first) chosen.push(first);
    const second = pick(options.filter((o) => o !== first));
    if (second && rng() < 0.5) chosen.push(second);
    palette.set(sc, chosen);
  }

  const left = new Map(stockLeft ?? []);
  const placements: Placement[] = [];
  for (const slot of template.slots) {
    const candidates = slot.accepts.flatMap((sc) => palette.get(sc) ?? []).filter((f) => !stockLeft || (left.get(f.id) ?? 0) > 0);
    const f = pick(candidates);
    if (!f) continue;
    if (stockLeft) left.set(f.id, (left.get(f.id) ?? 0) - 1);
    placements.push({ slotId: slot.id, flowerVariantId: f.id, twist: randomTwist(rng) });
    if (placements.length >= template.maxStems) break;
  }
  return placements;
}

/** Client-side price preview; the API recalculates this as the source of truth. */
export function previewDesignPrice(
  design: Pick<Design, "placements" | "wrapId" | "ribbonId">,
  template: { basePriceCents: number },
  flowerPrices: Map<string, number>,
  wrapPrices: Map<string, number>,
  ribbonPrices: Map<string, number>,
): number {
  return priceDesign({
    templateBaseCents: template.basePriceCents,
    stemPricesCents: design.placements.map((p) => flowerPrices.get(p.flowerVariantId) ?? 0),
    wrapCents: wrapPrices.get(design.wrapId) ?? 0,
    ribbonCents: ribbonPrices.get(design.ribbonId) ?? 0,
  });
}
