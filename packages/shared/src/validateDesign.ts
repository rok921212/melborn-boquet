import type { Design } from "./schemas/design";
import type { SizeClass, Slot } from "./schemas/template";

export interface DesignRulesContext {
  template: { id: string; slots: Slot[]; minStems: number; maxStems: number; active?: boolean };
  flowers: Map<string, { sizeClass: SizeClass; active: boolean; stock: number }>;
  wrap?: { active: boolean } | null;
  ribbon?: { active: boolean } | null;
}

export interface DesignIssue {
  code: string;
  message: string;
  slotId?: string;
}

/** Business-rule validation for a design (its shape is validated separately by DesignSchema). */
export function validateDesign(design: Design, ctx: DesignRulesContext): DesignIssue[] {
  const issues: DesignIssue[] = [];
  const { template } = ctx;

  if (design.templateId !== template.id || template.active === false) {
    issues.push({ code: "TEMPLATE_UNAVAILABLE", message: "This bouquet shape is not available" });
  }
  if (!ctx.wrap?.active) issues.push({ code: "WRAP_UNAVAILABLE", message: "Wrapping is not available" });
  if (!ctx.ribbon?.active) issues.push({ code: "RIBBON_UNAVAILABLE", message: "Ribbon is not available" });

  const slots = new Map(template.slots.map((s) => [s.id, s]));
  const used = new Set<string>();
  const stemsPerFlower = new Map<string, number>();

  for (const p of design.placements) {
    const slot = slots.get(p.slotId);
    if (!slot) {
      issues.push({ code: "UNKNOWN_SLOT", message: `Unknown slot ${p.slotId}`, slotId: p.slotId });
      continue;
    }
    if (used.has(p.slotId)) {
      issues.push({ code: "SLOT_TAKEN", message: `Slot ${p.slotId} is used twice`, slotId: p.slotId });
      continue;
    }
    used.add(p.slotId);

    const flower = ctx.flowers.get(p.flowerVariantId);
    if (!flower || !flower.active) {
      issues.push({
        code: "FLOWER_UNAVAILABLE",
        message: "A flower in this design is no longer available",
        slotId: p.slotId,
      });
      continue;
    }
    if (!slot.accepts.includes(flower.sizeClass)) {
      issues.push({
        code: "SIZE_NOT_ALLOWED",
        message: `That flower does not fit slot ${p.slotId}`,
        slotId: p.slotId,
      });
    }
    stemsPerFlower.set(p.flowerVariantId, (stemsPerFlower.get(p.flowerVariantId) ?? 0) + 1);
  }

  for (const [id, count] of stemsPerFlower) {
    const f = ctx.flowers.get(id);
    if (f && f.stock < count) {
      issues.push({ code: "OUT_OF_STOCK", message: "Not enough stems in stock for one of the flowers" });
    }
  }

  const stems = design.placements.length;
  if (stems < template.minStems) {
    issues.push({ code: "TOO_FEW_STEMS", message: `Add at least ${template.minStems} stems` });
  }
  if (stems > template.maxStems) {
    issues.push({ code: "TOO_MANY_STEMS", message: `Use at most ${template.maxStems} stems` });
  }
  return issues;
}
