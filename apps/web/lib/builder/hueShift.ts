/**
 * Colour-variant hue shift (§8.4), shared by the builder renderer and (by convention) the admin asset preview
 * (components/admin/assets/FlowerAssetPreview.tsx uses the same maths), so both show the same colour.
 *
 * The albedo is rotated around the grey axis in LINEAR space right after `#include <map_fragment>`, masked by
 * the type's mask map RED channel (white = shift petals, black = keep sepals/stems). Without a mask the whole
 * albedo is shifted.
 */
import type { FlowerVariantDto } from "@bloom/shared";

export const BLOOM_HUE_GLSL = /* glsl */ `
vec3 bloomHueRotate(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}
`;

export const hueShiftRadians = (deg: number) => (deg * Math.PI) / 180;

/**
 * The albedo a variant renders with: its own albedoUrl; or, for a hue-shift variant without one, the albedo of
 * the first sibling (same flowerTypeId, catalogue order) that has one; otherwise null (tint from colourHex).
 */
export function effectiveAlbedo(
  flower: FlowerVariantDto,
  catalogue: readonly FlowerVariantDto[],
): { url: string | null; hueShiftDeg: number | null } {
  const own = flower.assets?.albedoUrl ?? null;
  const hue = flower.assets?.hueShiftDeg ?? null;
  if (own) return { url: own, hueShiftDeg: hue };
  if (hue == null) return { url: null, hueShiftDeg: null };
  const sibling = catalogue.find((f) => f.flowerTypeId === flower.flowerTypeId && f.assets?.albedoUrl);
  return sibling?.assets.albedoUrl ? { url: sibling.assets.albedoUrl, hueShiftDeg: hue } : { url: null, hueShiftDeg: null };
}
