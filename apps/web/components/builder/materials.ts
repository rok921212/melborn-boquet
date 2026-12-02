/**
 * Flower materials per quality tier (§8.5, §8.6). Materials are shared: one per (tier material × part role ×
 * texture set × flags), never per flower — per-instance colour (variant colour + ±3 % jitter) comes from
 * `instanceColor`, so every variant of a flower type shares the same material and shader program.
 *
 *   high      MeshPhysicalMaterial, sheen 0.7 / sheenRoughness 0.45, DoubleSide, fake subsurface translucency,
 *             wind sway (vertex shader)
 *   balanced  MeshStandardMaterial + fresnel "sheen-ish" rim + cheap translucency
 *   low       MeshStandardMaterial (v1 look)
 *
 * Fake subsurface (no `transmission` — it costs an extra scene pass): light from the key light / sky that
 * arrives behind the visible face is wrapped through the petal, scaled by (1 − thickness) and tinted by the
 * petal colour. Thickness comes from the asset's thickness map, or the per-vertex `thick` gradient of the
 * procedural petals (thin edges glow, bases stay solid).
 *
 * Hue-shift path (lib/builder/hueShift.ts, same maths as the admin asset preview): variants with `hueShiftDeg`
 * and an albedo (their own or a sibling's) rotate the albedo hue in linear space where the mask's red channel
 * is white (petals) and leave black areas (sepals, stems) untouched; without a mask the whole albedo shifts.
 */
import * as THREE from "three";
import type { QualityTier } from "@/lib/builder/quality";
import { BLOOM_HUE_GLSL, hueShiftRadians } from "@/lib/builder/hueShift";
import type { KitMaps, KitRole } from "./flowerKits";

/** Uniforms shared by every flower material (updated once per frame by <MaterialDriver>). */
export const flowerUniforms = {
  uTime: { value: 0 },
  /** Direction toward the key light, view space. */
  uKeyDir: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
  /** World up, view space (sky translucency). */
  uUpDir: { value: new THREE.Vector3(0, 1, 0) },
  uKeyColor: { value: new THREE.Color(1, 0.97, 0.92) },
};

export interface FlowerMaterialOptions {
  tier: QualityTier;
  role: KitRole;
  vertexColors: boolean;
  /** Base colour (white when the colour comes from vertex/instance colours). */
  color?: string;
  maps?: KitMaps & { thicknessMap?: THREE.Texture | null; maskMap?: THREE.Texture | null };
  hueShiftDeg?: number | null;
  /** Ghost preview. */
  ghost?: boolean;
}

const cache = new Map<string, THREE.Material>();

const texId = (t?: THREE.Texture | null) => (t ? t.uuid.slice(0, 8) : "-");

function cacheKey(o: FlowerMaterialOptions) {
  const m = o.maps ?? {};
  return [
    o.tier.material,
    o.tier.wind ? "w" : "",
    o.role,
    o.vertexColors ? "vc" : "",
    o.color ?? "",
    o.ghost ? "ghost" : "",
    o.hueShiftDeg ?? "",
    texId(m.map),
    texId(m.normalMap),
    texId(m.roughnessMap),
    texId(m.aoMap),
    texId(m.thicknessMap),
    texId(m.maskMap),
  ].join("|");
}

/** Shared material for a flower part. Never dispose the result yourself; see disposeFlowerMaterials. */
export function flowerMaterial(o: FlowerMaterialOptions): THREE.Material {
  const key = cacheKey(o);
  let mat = cache.get(key);
  if (!mat) {
    mat = createMaterial(o);
    cache.set(key, mat);
  }
  return mat;
}

export function disposeFlowerMaterials() {
  for (const m of cache.values()) m.dispose();
  cache.clear();
}

function createMaterial(o: FlowerMaterialOptions): THREE.Material {
  const maps = o.maps ?? {};
  const isPetal = o.role === "petal";
  const translucent = o.role !== "centre" && o.tier.material !== "standard";
  const base: THREE.MeshStandardMaterialParameters = {
    color: o.color ?? "#ffffff",
    vertexColors: o.vertexColors,
    roughness: isPetal ? 0.6 : o.role === "green" ? 0.55 : 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
    map: maps.map ?? null,
    normalMap: o.tier.material === "standard" ? null : (maps.normalMap ?? null),
    roughnessMap: maps.roughnessMap ?? null,
    aoMap: o.tier.material === "standard" ? null : (maps.aoMap ?? null),
    flatShading: false,
    envMapIntensity: isPetal ? 0.9 : 0.8,
  };
  if (maps.map) base.alphaTest = 0.5; // alpha-tested petal cards; skipped otherwise (discard defeats early-z)
  if (o.ghost) Object.assign(base, { transparent: true, opacity: 0.55, depthWrite: false });

  let mat: THREE.MeshStandardMaterial;
  if (o.tier.material === "physical" && o.role !== "centre") {
    mat = new THREE.MeshPhysicalMaterial({
      ...base,
      sheen: isPetal ? 0.7 : 0.25,
      sheenRoughness: isPetal ? 0.45 : 0.6,
      sheenColor: new THREE.Color(isPetal ? "#fff4f4" : "#eef5e6"),
    });
  } else {
    mat = new THREE.MeshStandardMaterial(base);
  }

  // Hue shift rotates an albedo texture; a plain colourHex tint is already the variant's colour.
  const hue = isPetal && o.hueShiftDeg && maps.map ? o.hueShiftDeg : null;
  const flags = {
    wind: o.tier.wind && !o.ghost,
    translucent,
    sheenRim: o.tier.material === "standard-sheen" && o.role !== "centre",
    thickMap: translucent && !!maps.thicknessMap,
    hue: hue !== null,
    hueMask: hue !== null && !!maps.maskMap,
  };
  const anyInjection = flags.wind || flags.translucent || flags.sheenRim || flags.hue;
  if (!anyInjection) return mat;

  const uniforms = {
    uTransl: { value: isPetal ? (o.tier.material === "physical" ? 1 : 0.7) : 0.45 },
    uThicknessMap: { value: maps.thicknessMap ?? null },
    uMaskMap: { value: maps.maskMap ?? null },
    uHue: { value: hueShiftRadians(hue ?? 0) },
  };
  if (flags.thickMap) mat.defines = { ...mat.defines, USE_UV: "" };

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, flowerUniforms, uniforms);
    const defs = [
      flags.wind ? "#define FLOWER_WIND" : "",
      flags.translucent ? "#define FLOWER_TRANSLUCENT" : "",
      flags.sheenRim ? "#define FLOWER_SHEEN_RIM" : "",
      flags.thickMap ? "#define FLOWER_THICKNESS_MAP" : "",
      flags.hue ? "#define FLOWER_HUE_SHIFT" : "",
      flags.hueMask ? "#define FLOWER_HUE_MASK" : "",
    ].join("\n");

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
${defs}
attribute float thick;
varying float vThick;
uniform float uTime;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vThick = thick;
#ifdef FLOWER_WIND
  #ifdef USE_INSTANCING
    float windPhase = dot(instanceMatrix[3].xyz, vec3(3.1, 1.7, 2.3));
  #else
    float windPhase = 0.0;
  #endif
  float windH = clamp(position.y * 4.0, 0.0, 1.0);
  windH *= windH;
  transformed.x += (sin(uTime * 1.3 + windPhase) * 0.006 + sin(uTime * 3.7 + windPhase * 2.0 + position.y * 30.0) * 0.0012) * windH;
  transformed.z += cos(uTime * 1.1 + windPhase * 1.3) * 0.005 * windH;
#endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
${defs}
varying float vThick;
uniform vec3 uKeyDir;
uniform vec3 uUpDir;
uniform vec3 uKeyColor;
uniform float uTransl;
#ifdef FLOWER_THICKNESS_MAP
  uniform sampler2D uThicknessMap;
#endif
#ifdef FLOWER_HUE_SHIFT
  uniform sampler2D uMaskMap;
  uniform float uHue;
${BLOOM_HUE_GLSL}
#endif`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
#ifdef FLOWER_HUE_SHIFT
  {
    float hueMask = 1.0;
    #ifdef FLOWER_HUE_MASK
      hueMask = texture2D(uMaskMap, vMapUv).r;
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, max(bloomHueRotate(diffuseColor.rgb, uHue), 0.0), hueMask);
  }
#endif`,
      )
      .replace(
        "#include <opaque_fragment>",
        `{
  vec3 flowerV = normalize(vViewPosition);
#ifdef FLOWER_TRANSLUCENT
  float flowerThick = vThick;
  #ifdef FLOWER_THICKNESS_MAP
    flowerThick = texture2D(uThicknessMap, vUv).r;
  #endif
  vec3 flowerL = normalize(uKeyDir);
  // Light passing through toward the viewer + wrapped light arriving on the far side of the petal.
  float through = pow(saturate(dot(flowerV, -normalize(flowerL + normal * 0.35))), 3.0);
  float wrapBack = saturate(dot(-normal, flowerL) * 0.6 + 0.4) * 0.35;
  float sky = saturate(dot(-normal, normalize(uUpDir))) * 0.25;
  float flowerT = (through * 1.1 + wrapBack + sky) * (1.0 - flowerThick) * uTransl;
  vec3 flowerTint = diffuseColor.rgb * (0.55 + 0.45 * diffuseColor.rgb);
  outgoingLight += flowerTint * uKeyColor * flowerT * 0.6;
#endif
#ifdef FLOWER_SHEEN_RIM
  float flowerFres = pow(1.0 - saturate(dot(normal, flowerV)), 4.0);
  outgoingLight += mix(diffuseColor.rgb, vec3(1.0), 0.45) * flowerFres * 0.22;
#endif
}
#include <opaque_fragment>`,
      );
  };
  const programKey = `flower:${Object.entries(flags)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .join(",")}`;
  mat.customProgramCacheKey = () => programKey;
  return mat;
}
