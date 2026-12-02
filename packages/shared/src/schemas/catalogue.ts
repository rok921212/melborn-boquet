import type { SizeClass, Slot } from "./template";

/** Shapes returned by the API, shared so web and api agree. */

export interface ProductSizeDto {
  id: string;
  name: string;
  priceCents: number;
  inStock: boolean;
}

export interface ProductDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  images: string[];
  occasions: string[];
  colours: string[];
  fromPriceCents: number;
  sizes: ProductSizeDto[];
}

export interface FlowerVariantDto {
  id: string;
  flowerTypeId: string;
  flowerTypeName: string;
  colourName: string;
  colourHex: string;
  sizeClass: SizeClass;
  priceCents: number;
  modelUrl: string;
  inStock: boolean;
  /** Phase 8 realistic assets; every field may be null (builder then uses procedural flowers). */
  assets: FlowerAssetsDto;
}

export interface FlowerAssetsDto {
  lod0Url: string | null;
  lod1Url: string | null;
  lod2Url: string | null; // first-paint model; null = procedural flower until a model is uploaded
  normalMapUrl: string | null;
  roughnessMapUrl: string | null;
  aoMapUrl: string | null;
  thicknessMapUrl: string | null;
  maskMapUrl: string | null;
  albedoUrl: string | null; // per colour variant
  hueShiftDeg: number | null;
}

export interface TemplateDto {
  id: string;
  name: string;
  baseModelUrl: string;
  slots: Slot[];
  minStems: number;
  maxStems: number;
  basePriceCents: number;
}

export interface OptionDto {
  id: string;
  name: string;
  colourHex: string;
  priceCents: number;
}

export interface BuilderCatalogueDto {
  templates: TemplateDto[];
  flowers: FlowerVariantDto[];
  wraps: OptionDto[];
  ribbons: OptionDto[];
}

export interface DeliveryCheckDto {
  delivers: boolean;
  postcode: string;
  zoneName?: string;
  feeCents?: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
