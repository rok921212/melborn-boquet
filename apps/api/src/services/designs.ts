import {
  priceDesign,
  SlotListSchema,
  validateDesign,
  type Design,
  type DesignDto,
  type DesignIssue,
  DesignSchema,
} from "@bloom/shared";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";

type Db = Prisma.TransactionClient | typeof prisma;

export interface PricedDesign {
  issues: DesignIssue[];
  priceCents: number;
  templateName: string;
  /** flowerVariantId → "Rose (Red)" for order sheets */
  flowerNames: Record<string, string>;
  /** flowerVariantId → stems used */
  stems: Map<string, number>;
}

/** Validates a design against the live catalogue and prices it. The server's answer is final. */
export async function priceAndValidateDesign(design: Design, db: Db = prisma): Promise<PricedDesign> {
  const flowerIds = [...new Set(design.placements.map((p) => p.flowerVariantId))];
  // Sequential: `db` may be a transaction client (checkout), which can't run queries in parallel.
  const template = await db.bouquetTemplate.findUnique({ where: { id: design.templateId } });
  const flowers = await db.flowerVariant.findMany({ where: { id: { in: flowerIds } }, include: { flowerType: true } });
  const wrap = await db.wrapOption.findUnique({ where: { id: design.wrapId } });
  const ribbon = await db.ribbonOption.findUnique({ where: { id: design.ribbonId } });

  const stems = new Map<string, number>();
  for (const p of design.placements) stems.set(p.flowerVariantId, (stems.get(p.flowerVariantId) ?? 0) + 1);
  const flowerNames = Object.fromEntries(flowers.map((f) => [f.id, `${f.flowerType.name} (${f.colourName})`]));

  if (!template) {
    return {
      issues: [{ code: "TEMPLATE_UNAVAILABLE", message: "This bouquet shape is not available" }],
      priceCents: 0,
      templateName: "",
      flowerNames,
      stems,
    };
  }

  const issues = validateDesign(design, {
    template: {
      id: template.id,
      slots: SlotListSchema.parse(template.slots),
      minStems: template.minStems,
      maxStems: template.maxStems,
      active: template.active,
    },
    flowers: new Map(flowers.map((f) => [f.id, { sizeClass: f.sizeClass, active: f.active, stock: f.stock }])),
    wrap,
    ribbon,
  });

  const priceById = new Map(flowers.map((f) => [f.id, f.priceCents]));
  const priceCents = priceDesign({
    templateBaseCents: template.basePriceCents,
    stemPricesCents: design.placements.map((p) => priceById.get(p.flowerVariantId) ?? 0),
    wrapCents: wrap?.priceCents ?? 0,
    ribbonCents: ribbon?.priceCents ?? 0,
  });

  return { issues, priceCents, templateName: template.name, flowerNames, stems };
}

type DesignRow = Prisma.DesignGetPayload<object>;

export function toDesignDto(d: DesignRow): DesignDto {
  return {
    id: d.id,
    shareToken: d.shareToken,
    data: DesignSchema.parse(d.data),
    priceCents: d.priceCents,
    thumbnailUrl: d.thumbnailUrl,
    name: d.name,
    createdAt: d.createdAt.toISOString(),
  };
}
