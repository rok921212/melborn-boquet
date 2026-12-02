/**
 * Procedural flower "kits" (one per flower type and LOD), used whenever no real .glb exists (§6.8, §8.2).
 *
 * Phase 8 realism upgrade: petals are parametric surfaces (claw → blade → rounded tip) with cupping, a
 * lengthwise bow, rolled-back tips/edges on outer petals and ruffled edges. Every vertex carries:
 *   - `color`  base→tip gradient (darker, warmer petal bases and inner petals; greens with a lighter midrib)
 *   - `thick`  0 = thin edge … 1 = thick base, drives the fake-subsurface translucency when no thickness map
 *
 * A kit is a few merged geometries, each with a colour role:
 *   - "petal"  → vertex gradient × the variant's colour (via instanceColor, with per-slot jitter)
 *   - "green"  → leaves, sepals, stems (vertex colour = their own green)
 *   - "centre" → stamens / flower centres (vertex colour = their own colour)
 * Conventions (unchanged from v1): origin at the stem base, flower facing +Y, focal flower ≈ 0.42 units wide.
 * A .glb is converted into the same Kit shape (glbToKit), so the instanced renderer doesn't care about the source.
 *
 * LOD: 0 = high tier, 1 = balanced, 2 = low (≈ v1 triangle counts). See kitTriangles / logKitBudgets.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, type SizeClass } from "@bloom/shared";
import { shapeFor, type FlowerShape } from "@/lib/builder/flowerTypes";

export type KitRole = "petal" | "green" | "centre";
export type Lod = 0 | 1 | 2;

export interface KitMaps {
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  roughnessMap?: THREE.Texture | null;
  aoMap?: THREE.Texture | null;
}

export interface KitPart {
  geometry: THREE.BufferGeometry;
  role: KitRole;
  /** Base colour for parts without vertex colours (GLB parts). */
  color?: string;
  /** Textures embedded in a GLB (asset URLs from the catalogue override them). */
  maps?: KitMaps;
}
export interface Kit {
  /** Stable id used to share materials between instanced meshes. */
  id: string;
  parts: KitPart[];
  source: "procedural" | "glb";
}

export const SIZE_SCALE: Record<SizeClass, number> = { FOCAL: 1, MEDIUM: 0.9, SMALL: 0.85, FILLER: 1, GREENERY: 1.1 };

// ---------- colour helpers (vertex colours are linear) ----------

const C = (hex: string) => new THREE.Color(hex); // sRGB hex → linear (ColorManagement)
const mul = (r: number, g: number, b: number) => new THREE.Color(r, g, b); // raw linear multiplier
const tmpColor = new THREE.Color();

const GREENS = {
  stem: C("#557343"),
  sepal: C("#3d5c2c"),
  leaf: C("#46692f"),
  leafBase: C("#2c4520"),
  leafTip: C("#5c7f3c"),
  gypStem: C("#7d9467"),
};

// ---------- geometry helpers ----------

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();

/** Clone `geom` with a transform applied (keeps the index, so merged kits stay compact). */
function placed(
  geom: THREE.BufferGeometry,
  pos: readonly [number, number, number],
  rot: readonly [number, number, number] = [0, 0, 0],
  scale: readonly [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  tmpQ.setFromEuler(tmpE.set(rot[0], rot[1], rot[2], "YXZ"));
  tmpM.compose(tmpV.set(pos[0], pos[1], pos[2]), tmpQ, tmpS.set(scale[0], scale[1], scale[2]));
  return geom.clone().applyMatrix4(tmpM);
}

/** Give a primitive the attributes every kit geometry shares (color, thick). */
function paint(
  geom: THREE.BufferGeometry,
  color: THREE.Color | ((y: number) => THREE.Color),
  thick = 1,
): THREE.BufferGeometry {
  const pos = geom.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const th = new Float32Array(pos.count).fill(thick);
  for (let i = 0; i < pos.count; i++) {
    const c = typeof color === "function" ? color(pos.getY(i)) : color;
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geom.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  geom.setAttribute("thick", new THREE.BufferAttribute(th, 1));
  if (!geom.attributes.uv) geom.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  if (!geom.index) {
    const idx = Array.from({ length: pos.count }, (_, i) => i);
    geom.setIndex(idx);
  }
  return geom;
}

function merge(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geoms, false) ?? geoms[0];
  for (const g of geoms) if (g !== merged) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

interface PetalOpts {
  length: number;
  width: number;
  /** Cross-section cupping (edges curve toward +Z, the inner face). */
  cup?: number;
  /** Lengthwise bow toward the inner face. */
  bow?: number;
  /** Tip rolled back (away from the inner face). */
  curl?: number;
  /** Edges rolled back (rose outer petals). */
  edgeCurl?: number;
  /** Edge waviness. */
  ruffle?: number;
  ruffleFreq?: number;
  /** Where the blade is widest (0..1 along the length). */
  widest?: number;
  /** Narrow claw at the base (0 = full width, 1 = pointed base). */
  claw?: number;
  /** Pointed tip (0 = round, 1 = pointed). */
  point?: number;
  segU: number;
  segV: number;
  base: THREE.Color;
  tip: THREE.Color;
  /** Midrib colour (leaves), blended along u≈0. */
  rib?: THREE.Color;
  seed?: number;
}

/**
 * One petal/leaf as a curved grid. Local frame: grows along +Y from the origin, inner face toward +Z.
 * Indexed, with position/normal/uv/color/thick.
 */
function petalGeometry(o: PetalOpts): THREE.BufferGeometry {
  const { length: L, width: W, segU, segV } = o;
  const cup = o.cup ?? 0.4;
  const bow = o.bow ?? 0.1;
  const curl = o.curl ?? 0;
  const edgeCurl = o.edgeCurl ?? 0;
  const ruffle = o.ruffle ?? 0;
  const freq = o.ruffleFreq ?? 7;
  const widest = o.widest ?? 0.6;
  const claw = o.claw ?? 0.6;
  const point = o.point ?? 0;
  const seed = o.seed ?? 0;
  const nu = segU + 1;
  const nv = segV + 1;
  const pos = new Float32Array(nu * nv * 3);
  const uv = new Float32Array(nu * nv * 2);
  const col = new Float32Array(nu * nv * 3);
  const thick = new Float32Array(nu * nv);
  let k = 0;
  for (let j = 0; j < nv; j++) {
    const v = j / segV;
    // Width profile: claw → widest → rounded (or pointed) tip.
    let shape: number;
    if (v <= widest) shape = lerp(1 - claw, 1, Math.sin((Math.PI / 2) * (v / widest)));
    else {
      const t = (v - widest) / (1 - widest);
      shape = lerp(Math.sqrt(Math.max(0, 1 - t * t)), 1 - t, point);
    }
    shape = Math.max(shape, 0.015);
    for (let i = 0; i < nu; i++) {
      const u = (i / segU) * 2 - 1;
      const au = Math.abs(u);
      const x = (u * W * shape) / 2;
      let z = cup * W * 0.5 * u * u * (0.35 + 0.65 * v) * shape + bow * L * v * v;
      z -= curl * L * Math.max(0, v - 0.55) ** 2 * 4.5;
      z -= edgeCurl * W * au ** 4 * v * v;
      z += ruffle * W * Math.sin(u * freq + seed * 3.1 + v * 5) * (au * 0.7 + 0.3) * v * v;
      const y = v * L - curl * L * Math.max(0, v - 0.7) ** 2 * 1.2;
      pos.set([x, y, z], k * 3);
      uv.set([u * 0.5 + 0.5, v], k * 2);
      tmpColor.copy(o.base).lerp(o.tip, smooth(v, 0, 0.75));
      if (o.rib) tmpColor.lerp(o.rib, Math.max(0, 1 - au * 6) * 0.6);
      else tmpColor.multiplyScalar(1 + 0.06 * au * v); // edges catch a little more light
      col.set([tmpColor.r, tmpColor.g, tmpColor.b], k * 3);
      thick[k] = THREE.MathUtils.clamp((1 - v) * 0.75 + (1 - au) * 0.25, 0, 1);
      k++;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < segV; j++)
    for (let i = 0; i < segU; i++) {
      const a = j * nu + i;
      const b = a + 1;
      const c = a + nu;
      const d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("thick", new THREE.BufferAttribute(thick, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * Place a petal around the flower axis: angle `a` around Y, `tilt` from vertical (negative leans in, π/2 is
 * flat open), inner face toward the axis.
 */
function around(geom: THREE.BufferGeometry, a: number, radius: number, y: number, tilt: number, roll = 0) {
  return placed(geom, [Math.cos(a) * radius, y, Math.sin(a) * radius], [-tilt, -Math.PI / 2 - a, roll]);
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function stemPart(length: number, r0: number, r1: number, radial: number, y0 = -0.04): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, length, radial, 1, true);
  return paint(placed(g, [0, y0 + length / 2, 0]), GREENS.stem, 1);
}

function sepals(n: number, len: number, lod: Lod, y = 0.035, tilt = 2.0, seed = 1): THREE.BufferGeometry[] {
  const seg = lod === 0 ? [3, 5] : lod === 1 ? [2, 3] : [1, 2];
  const rng = mulberry32(seed);
  return Array.from({ length: n }, (_, i) => {
    const g = petalGeometry({
      length: len * (0.85 + rng() * 0.3),
      width: len * 0.28,
      cup: 0.3,
      bow: -0.15,
      curl: 0.25,
      widest: 0.25,
      claw: 0.2,
      point: 1,
      segU: seg[0],
      segV: seg[1],
      base: GREENS.sepal,
      tip: GREENS.leafTip,
    });
    const out = around(g, (i / n) * Math.PI * 2 + rng() * 0.3, 0.02, y, tilt + rng() * 0.25);
    g.dispose();
    return out;
  });
}

function leafGeom(lod: Lod, length = 0.2, width = 0.07, seed = 0): THREE.BufferGeometry {
  const seg = lod === 0 ? [6, 10] : lod === 1 ? [4, 6] : [2, 3];
  return petalGeometry({
    length,
    width,
    cup: 0.35,
    bow: -0.25,
    curl: 0.05,
    widest: 0.38,
    claw: 0.85,
    point: 0.9,
    ruffle: lod === 0 ? 0.02 : 0,
    segU: seg[0],
    segV: seg[1],
    base: GREENS.leafBase,
    tip: GREENS.leafTip,
    rib: C("#8aa66a"),
    seed,
  });
}

// ---------- kits ----------

function rose(lod: Lod): Kit {
  const n = [26, 18, 12][lod];
  const seg = ([[8, 10], [5, 6], [3, 3]] as const)[lod];
  const rng = mulberry32(11);
  const petals: THREE.BufferGeometry[] = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1); // 0 = innermost
    const g = petalGeometry({
      length: lerp(0.075, 0.17, t ** 0.8),
      width: lerp(0.07, 0.19, t),
      cup: lerp(0.95, 0.45, t),
      bow: lerp(0.25, 0.05, t),
      curl: lerp(0, 0.42, t ** 2),
      edgeCurl: lerp(0, 0.5, t ** 2),
      ruffle: 0.015,
      widest: 0.62,
      claw: 0.55,
      segU: seg[0],
      segV: seg[1],
      // Inner petals sit in shadow and are more saturated; bases are darker.
      base: mul(0.5, 0.42, 0.42).multiplyScalar(lerp(0.75, 1, t)),
      tip: mul(1, 1, 1).multiplyScalar(lerp(0.72, 1, t)),
      seed: k,
    });
    petals.push(around(g, k * GOLDEN + rng() * 0.15, lerp(0.006, 0.04, t), lerp(0.085, 0.045, t), lerp(-0.42, 1.18, t ** 1.4), (rng() - 0.5) * 0.2));
    g.dispose();
  }
  const hip = paint(
    placed(new THREE.SphereGeometry(0.042, [12, 8, 6][lod], [8, 5, 4][lod]), [0, 0.035, 0], [0, 0, 0], [1, 0.8, 1]),
    GREENS.sepal,
  );
  const green = merge([hip, stemPart(0.08, 0.012, 0.016, [8, 6, 5][lod]), ...sepals(5, 0.11, lod, 0.04, 2.1, 3)]);
  return { id: `rose:${lod}`, source: "procedural", parts: [{ geometry: merge(petals), role: "petal" }, { geometry: green, role: "green" }] };
}

function peony(lod: Lod): Kit {
  const n = [64, 40, 22][lod];
  const seg = ([[6, 7], [4, 5], [2, 3]] as const)[lod];
  const rng = mulberry32(21);
  const petals: THREE.BufferGeometry[] = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    const g = petalGeometry({
      length: lerp(0.07, 0.17, t ** 1.2),
      width: lerp(0.08, 0.2, t),
      cup: lerp(1.1, 0.7, t),
      bow: lerp(0.3, 0.15, t),
      curl: t > 0.85 ? 0.15 : 0,
      ruffle: lerp(0.09, 0.04, t),
      ruffleFreq: 9 + rng() * 4,
      widest: 0.7,
      claw: 0.5,
      segU: seg[0],
      segV: seg[1],
      base: mul(0.62, 0.52, 0.5).multiplyScalar(lerp(0.8, 1, t)),
      tip: mul(1, 1, 1).multiplyScalar(lerp(0.85, 1, t)),
      seed: k * 7,
    });
    petals.push(around(g, k * GOLDEN + rng() * 0.3, lerp(0.01, 0.05, t), lerp(0.1, 0.04, t), lerp(-0.2, 1.05, t ** 1.6), (rng() - 0.5) * 0.5));
    g.dispose();
  }
  const green = merge([stemPart(0.07, 0.013, 0.017, [8, 6, 5][lod]), ...sepals(5, 0.09, lod, 0.035, 2.2, 5)]);
  return { id: `peony:${lod}`, source: "procedural", parts: [{ geometry: merge(petals), role: "petal" }, { geometry: green, role: "green" }] };
}

function tulip(lod: Lod): Kit {
  const seg = ([[8, 12], [5, 7], [3, 4]] as const)[lod];
  const petals: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    const outer = k % 2 === 0;
    const g = petalGeometry({
      length: outer ? 0.2 : 0.19,
      width: outer ? 0.13 : 0.12,
      cup: 1.0,
      bow: 0.32,
      curl: outer ? 0.04 : 0,
      widest: 0.55,
      claw: 0.3,
      point: 0.35,
      segU: seg[0],
      segV: seg[1],
      base: mul(0.55, 0.52, 0.32),
      tip: mul(1, 1, 1),
      seed: k,
    });
    petals.push(around(g, (k / 6) * Math.PI * 2, outer ? 0.03 : 0.022, 0.04, outer ? 0.2 : 0.1));
    g.dispose();
  }
  const leaf = leafGeom(lod, 0.32, 0.075, 2);
  const centre = paint(new THREE.CylinderGeometry(0.012, 0.014, 0.06, [6, 5, 4][lod]).translate(0, 0.07, 0), C("#3b3a2a"), 1);
  const green = merge([
    stemPart(0.1, 0.012, 0.012, [8, 6, 5][lod], -0.06),
    paint(placed(new THREE.SphereGeometry(0.026, 8, 5), [0, 0.04, 0]), GREENS.stem),
    around(leaf, 0.4, 0.01, -0.06, 0.35),
  ]);
  leaf.dispose();
  return {
    id: `tulip:${lod}`,
    source: "procedural",
    parts: [
      { geometry: merge(petals), role: "petal" },
      { geometry: green, role: "green" },
      { geometry: merge([centre]), role: "centre" },
    ],
  };
}

function lisianthus(lod: Lod): Kit {
  const seg = ([[8, 9], [5, 6], [3, 3]] as const)[lod];
  const petals: THREE.BufferGeometry[] = [];
  const layers: [number, number, number, number][] = lod === 2 ? [[5, 0, 0.55, 0.16]] : [[5, 0, 0.62, 0.17], [5, 0.6, 0.25, 0.14]];
  for (const [n, offset, tilt, len] of layers)
    for (let k = 0; k < n; k++) {
      const g = petalGeometry({
        length: len,
        width: len * 1.05,
        cup: 0.55,
        bow: 0.2,
        curl: 0.08,
        ruffle: 0.06,
        ruffleFreq: 11,
        widest: 0.65,
        claw: 0.55,
        segU: seg[0],
        segV: seg[1],
        base: mul(0.62, 0.68, 0.45),
        tip: mul(1, 1, 1),
        seed: k + offset * 10,
      });
      petals.push(around(g, (k / n) * Math.PI * 2 + offset, 0.012, 0.045, tilt, 0.25));
      g.dispose();
    }
  const stamenCount = [6, 5, 0][lod];
  const stamens: THREE.BufferGeometry[] = [paint(new THREE.CylinderGeometry(0.004, 0.005, 0.07, 5).translate(0, 0.08, 0), C("#b9c77a"))];
  for (let i = 0; i < stamenCount; i++) {
    const a = (i / stamenCount) * Math.PI * 2;
    stamens.push(
      paint(placed(new THREE.SphereGeometry(0.007, 5, 3), [Math.cos(a) * 0.012, 0.1, Math.sin(a) * 0.012], [0, 0, 0], [1, 1.6, 1]), C("#e8c34e")),
    );
  }
  const green = merge([stemPart(0.07, 0.01, 0.012, [6, 5, 4][lod]), ...sepals(5, 0.05, lod, 0.035, 1.2, 7)]);
  return {
    id: `lisianthus:${lod}`,
    source: "procedural",
    parts: [
      { geometry: merge(petals), role: "petal" },
      { geometry: green, role: "green" },
      { geometry: merge(stamens), role: "centre" },
    ],
  };
}

function gypsophila(lod: Lod): Kit {
  const rng = mulberry32(7);
  const n = [44, 30, 16][lod];
  const floretPetal = petalGeometry({ length: 0.02, width: 0.02, cup: 0.4, segU: 1, segV: 1, base: mul(0.85, 0.85, 0.8), tip: mul(1, 1, 1) });
  const dot = paint(new THREE.IcosahedronGeometry(1, 0), mul(1, 1, 1), 0.3);
  const stem = new THREE.CylinderGeometry(0.0025, 0.004, 1, 3, 1, true);
  const flowers: THREE.BufferGeometry[] = [];
  const stems: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const r = 0.03 + rng() * 0.16;
    const y = 0.1 + rng() * 0.11 - r * 0.25;
    const p: [number, number, number] = [Math.cos(a) * r, y, Math.sin(a) * r];
    const s = 0.016 + rng() * 0.01;
    if (lod === 2) flowers.push(placed(dot, p, [rng(), rng(), 0], [s, s, s]));
    else {
      // Tiny five-petal floret facing outward-up.
      const facing = new THREE.Vector3(p[0], p[1] + 0.15, p[2]).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(up, facing);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...p), q, new THREE.Vector3(1, 1, 1));
      for (let k = 0; k < 5; k++) {
        const pg = around(floretPetal, (k / 5) * Math.PI * 2 + rng(), 0.002, 0, 1.2);
        flowers.push(pg.applyMatrix4(m));
      }
    }
    const len = Math.hypot(...p);
    const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(...p).normalize());
    const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
    stems.push(paint(placed(stem, [p[0] / 2, p[1] / 2, p[2] / 2], [e.x, e.y, e.z], [1, len, 1]), GREENS.gypStem));
  }
  floretPetal.dispose();
  dot.dispose();
  stem.dispose();
  return {
    id: `gypsophila:${lod}`,
    source: "procedural",
    parts: [
      { geometry: merge(flowers), role: "petal" },
      { geometry: merge(stems), role: "green" },
    ],
  };
}

function eucalyptus(lod: Lod): Kit {
  const pairs = [7, 6, 5][lod];
  const seg = ([[5, 6], [3, 4], [2, 2]] as const)[lod];
  const leaves: THREE.BufferGeometry[] = [];
  const rng = mulberry32(5);
  for (let i = 0; i < pairs; i++) {
    const y = 0.04 + i * 0.045;
    const size = 0.085 - i * 0.006;
    for (const side of [0, Math.PI]) {
      const g = petalGeometry({
        length: size,
        width: size * 0.95,
        cup: 0.2,
        bow: -0.1,
        widest: 0.5,
        claw: 0.75,
        segU: seg[0],
        segV: seg[1],
        base: mul(0.78, 0.82, 0.8),
        tip: mul(1, 1, 1),
        rib: mul(0.92, 0.95, 0.9),
        seed: i,
      });
      leaves.push(around(g, i * 1.4 + side + rng() * 0.2, 0.008, y, 1.05 + rng() * 0.3, (rng() - 0.5) * 0.4));
      g.dispose();
    }
  }
  const stem = stemPart(0.36, 0.008, 0.004, [5, 4, 3][lod], 0);
  return { id: `eucalyptus:${lod}`, source: "procedural", parts: [{ geometry: merge(leaves), role: "petal" }, { geometry: merge([stem]), role: "green" }] };
}

function generic(lod: Lod): Kit {
  const n = [16, 14, 10][lod];
  const seg = ([[4, 8], [3, 5], [1, 3]] as const)[lod];
  const petals: THREE.BufferGeometry[] = [];
  for (let k = 0; k < n; k++) {
    const g = petalGeometry({
      length: 0.15,
      width: 0.045,
      cup: 0.4,
      bow: -0.05,
      curl: 0.12,
      widest: 0.55,
      claw: 0.4,
      point: 0.2,
      segU: seg[0],
      segV: seg[1],
      base: mul(0.8, 0.78, 0.65),
      tip: mul(1, 1, 1),
      seed: k,
    });
    petals.push(around(g, (k / n) * Math.PI * 2, 0.03, 0.07, 1.3));
    g.dispose();
  }
  const centre = paint(
    placed(new THREE.SphereGeometry(0.04, [12, 8, 6][lod], [6, 5, 3][lod], 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.065, 0], [0, 0, 0], [1, 0.6, 1]),
    (y) => C("#c99a2e").lerp(C("#6b4a1c"), smooth(y, 0.065, 0.09)),
  );
  const green = merge([stemPart(0.08, 0.01, 0.013, [6, 5, 4][lod]), ...sepals(6, 0.06, lod, 0.05, 1.6, 9)]);
  return {
    id: `generic:${lod}`,
    source: "procedural",
    parts: [
      { geometry: merge(petals), role: "petal" },
      { geometry: green, role: "green" },
      { geometry: merge([centre]), role: "centre" },
    ],
  };
}

const BUILDERS: Record<FlowerShape, (lod: Lod) => Kit> = { rose, peony, tulip, lisianthus, gypsophila, eucalyptus, generic };

const cache = new Map<string, Kit>();

/** Memoised procedural kit for a flower type + LOD (geometries are shared by every instance of that type). */
export function proceduralKit(flowerTypeName: string, lod: Lod = 2): Kit {
  const shape = shapeFor(flowerTypeName);
  const key = `${shape}:${lod}`;
  let kit = cache.get(key);
  if (!kit) {
    kit = BUILDERS[shape](lod);
    cache.set(key, kit);
  }
  return kit;
}

let leafCache: Map<Lod, THREE.BufferGeometry> = new Map();
/** Single foliage leaf for the dome scatter (instanced). */
export function foliageLeaf(lod: Lod): THREE.BufferGeometry {
  let g = leafCache.get(lod);
  if (!g) {
    g = leafGeom(lod, 0.26, 0.09, 4);
    leafCache.set(lod, g);
  }
  return g;
}

/** Free GPU memory when the builder canvas unmounts. */
export function disposeProceduralKits() {
  for (const kit of cache.values()) for (const p of kit.parts) p.geometry.dispose();
  cache.clear();
  for (const g of leafCache.values()) g.dispose();
  leafCache = new Map();
}

const GREEN_NAME = /leaf|leaves|stem|sepal|calyx|foliage|green/i;
const PETAL_NAME = /petal|bloom|flower|head/i;

/** Convert a loaded glTF scene into a Kit (geometry baked into the model's root space, embedded maps kept). */
export function glbToKit(root: THREE.Object3D, id: string): Kit {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts: KitPart[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
    if (!geometry.attributes.thick) {
      geometry.setAttribute("thick", new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(0.5), 1));
    }
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
    const label = `${mesh.name} ${material?.name ?? ""}`;
    const role: KitRole = GREEN_NAME.test(label) ? "green" : PETAL_NAME.test(label) ? "petal" : "centre";
    parts.push({
      geometry,
      role,
      color: `#${material?.color?.getHexString() ?? "ffffff"}`,
      maps: {
        map: material?.map ?? null,
        normalMap: material?.normalMap ?? null,
        roughnessMap: material?.roughnessMap ?? null,
        aoMap: material?.aoMap ?? null,
      },
    });
  });
  return { id, parts, source: "glb" };
}

/** Triangle count of a geometry / kit (for perf budgets / debugging). */
export function geometryTriangles(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}
export function kitTriangles(kit: Kit): number {
  return kit.parts.reduce((n, p) => n + geometryTriangles(p.geometry), 0);
}

const logged = new Set<string>();
/** Dev only: log the procedural kit triangle counts for a LOD once. */
export function logKitBudgets(lod: Lod) {
  if (process.env.NODE_ENV === "production" || logged.has(`kits:${lod}`)) return;
  logged.add(`kits:${lod}`);
  const rows = Object.fromEntries(
    (Object.keys(BUILDERS) as FlowerShape[]).map((shape) => [shape, kitTriangles(proceduralKit(shape, lod))]),
  );
  console.info(`[builder] procedural kit triangles @ LOD${lod}`, rows);
}
