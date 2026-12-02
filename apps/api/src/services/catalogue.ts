import type { BuilderCatalogueDto, ProductDto, Slot } from "@bloom/shared";
import { SlotListSchema } from "@bloom/shared";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";

const productInclude = { sizes: { orderBy: { sortOrder: "asc" } } } as const;
type ProductWithSizes = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

export function toProductDto(p: ProductWithSizes): ProductDto {
  const prices = p.sizes.map((s) => s.priceCents);
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    images: p.images,
    occasions: p.occasions,
    colours: p.colours,
    fromPriceCents: prices.length ? Math.min(...prices) : 0,
    sizes: p.sizes.map((s) => ({
      id: s.id,
      name: s.name,
      priceCents: s.priceCents,
      inStock: s.stock === null || s.stock > 0,
    })),
  };
}

export interface ProductFilters {
  occasion?: string;
  colour?: string;
  flowerType?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  featured?: boolean;
}

export async function listProducts(f: ProductFilters): Promise<ProductDto[]> {
  const where: Prisma.ProductWhereInput = { active: true };
  if (f.occasion) where.occasions = { has: f.occasion };
  if (f.colour) where.colours = { has: f.colour };
  if (f.flowerType) where.flowerTypes = { has: f.flowerType };
  if (f.featured) where.featured = true;
  if (f.minPriceCents !== undefined || f.maxPriceCents !== undefined) {
    where.sizes = { some: { priceCents: { gte: f.minPriceCents, lte: f.maxPriceCents } } };
  }
  const rows = await prisma.product.findMany({
    where,
    include: productInclude,
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(toProductDto);
}

export async function getProductBySlug(slug: string): Promise<ProductDto | null> {
  const p = await prisma.product.findFirst({ where: { slug, active: true }, include: productInclude });
  return p ? toProductDto(p) : null;
}

export async function getBuilderCatalogue(): Promise<BuilderCatalogueDto> {
  const [templates, flowers, wraps, ribbons] = await Promise.all([
    prisma.bouquetTemplate.findMany({ where: { active: true } }),
    prisma.flowerVariant.findMany({
      where: { active: true },
      include: { flowerType: true },
      orderBy: [{ sizeClass: "asc" }, { priceCents: "desc" }],
    }),
    prisma.wrapOption.findMany({ where: { active: true } }),
    prisma.ribbonOption.findMany({ where: { active: true } }),
  ]);

  return {
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      baseModelUrl: t.baseModelUrl,
      slots: SlotListSchema.parse(t.slots) as Slot[],
      minStems: t.minStems,
      maxStems: t.maxStems,
      basePriceCents: t.basePriceCents,
    })),
    flowers: flowers.map((v) => ({
      id: v.id,
      flowerTypeId: v.flowerTypeId,
      flowerTypeName: v.flowerType.name,
      colourName: v.colourName,
      colourHex: v.colourHex,
      sizeClass: v.sizeClass,
      priceCents: v.priceCents,
      modelUrl: v.flowerType.modelUrl,
      inStock: v.stock > 0,
      assets: {
        lod0Url: v.flowerType.lod0Url,
        lod1Url: v.flowerType.lod1Url,
        lod2Url: v.flowerType.lod2Url,
        normalMapUrl: v.flowerType.normalMapUrl,
        roughnessMapUrl: v.flowerType.roughnessMapUrl,
        aoMapUrl: v.flowerType.aoMapUrl,
        thicknessMapUrl: v.flowerType.thicknessMapUrl,
        maskMapUrl: v.flowerType.maskMapUrl,
        albedoUrl: v.albedoUrl,
        hueShiftDeg: v.hueShiftDeg,
      },
    })),
    wraps: wraps.map(({ id, name, colourHex, priceCents }) => ({ id, name, colourHex, priceCents })),
    ribbons: ribbons.map(({ id, name, colourHex, priceCents }) => ({ id, name, colourHex, priceCents })),
  };
}
