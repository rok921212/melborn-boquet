"use client";

/**
 * The 3D bouquet view (§6.6, Phase 8 §8.2–8.7). Loaded with next/dynamic({ ssr: false }) from BuilderApp, so
 * three.js never runs on the server and isn't in the initial bundle.
 *
 * Quality tiers (lib/builder/quality.ts) drive DPR, shadows, materials, LOD, post-FX and wind:
 *   high      physical petals + translucency + sheen, accumulative soft shadows, N8AO/DoF/SMAA, wind (frameloop always)
 *   balanced  standard + sheen rim, contact shadows, native MSAA, demand rendering
 *   low       ≈ v1: standard materials, v1 triangle counts, baked blob shadow, demand rendering
 * Real assets (catalogue `flower.assets`) stream progressively: LOD2 first, then the tier's LOD; any failure
 * falls back silently to the procedural kit.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { create } from "zustand";
import { mulberry32, type FlowerVariantDto, type Placement, type Slot } from "@bloom/shared";
import { useShallow } from "zustand/react/shallow";
import { activeFlowerOf, slotsAccepting, tapCandidates, templateOf, useBuilder } from "@/stores/builderStore";
import { nearestSlotToRay, orientationQuat } from "@/lib/builder/geometry";
import { encodeThumbnail, registerView, THUMB_SIZE } from "@/lib/builder/viewBridge";
import { isSlow, TIERS, type QualityTier } from "@/lib/builder/quality";
import { effectiveAlbedo } from "@/lib/builder/hueShift";
import { initQuality, renderTierName, thumbnailTier, useLiveTier, useQuality, useRenderTier } from "@/lib/builder/qualityStore";
import {
  disposeProceduralKits,
  foliageLeaf,
  geometryTriangles,
  glbToKit,
  logKitBudgets,
  proceduralKit,
  SIZE_SCALE,
  type Kit,
} from "./flowerKits";
import { disposeFlowerMaterials, flowerMaterial, flowerUniforms } from "./materials";
import {
  disposeAllAssets,
  disposeGltf,
  disposeTexture,
  lodUrl,
  releaseAsset,
  retainAsset,
  useAssetTexture,
  useFlowerGltf,
} from "./assets";
import { GroundShadow, KeyLight, KEY_LIGHT_POSITION, StudioEnvironment } from "./Studio";
import { fxBridge, loadPostFx } from "./fxBridge";
import { ErrorBoundary } from "./ErrorBoundary";

const PostFx = lazy(loadPostFx);

// This module only loads in the browser (next/dynamic ssr:false); pick the initial tier before the first render.
if (typeof window !== "undefined") void initQuality();

/** Real .glb flower models: v2 `assets.lod*Url` always; the v1 `modelUrl` only when opted in. */
const USE_V1_GLB_MODELS = process.env.NEXT_PUBLIC_BUILDER_GLB === "1";

// Narrow FOV (30°) product-photo camera; distances scaled from v1 (40°) so the framing is unchanged.
const FOV = 30;
const CAMERA_POSITION: [number, number, number] = [0, 3.4, 6.8];
const CAMERA_TARGET: [number, number, number] = [0, -0.45, 0];
const THUMB_CAMERA: [number, number, number] = [0, 3.7, 5.9];
const THUMB_TARGET: [number, number, number] = [0, -0.35, 0];

// Wrap cone: open paper cone under the flower dome.
const CONE_TOP_Y = 0.4;
const CONE_BOTTOM_Y = -1.5;
const CONE_TOP_R = 1.1;
const CONE_BOTTOM_R = 0.16;
const RIBBON_Y = -1.12;
const coneRadiusAt = (y: number) =>
  CONE_BOTTOM_R + ((y - CONE_BOTTOM_Y) / (CONE_TOP_Y - CONE_BOTTOM_Y)) * (CONE_TOP_R - CONE_BOTTOM_R);

/** Procedural kits are modelled at real-ish proportions; scale up so blooms close the gaps between slots. */
const FLOWER_SCALE = 1.45;

const SLOT_TARGET_RADIUS: Record<Slot["ring"], number> = { CENTER: 0.26, INNER: 0.24, OUTER: 0.2 };

export const STUDIO_BACKGROUND = "#efe9df";

const IS_DEV = process.env.NODE_ENV !== "production";

/** Bumped whenever instanced geometry changes, so static shadows know to recompute. */
const useSceneVersion = create<{ version: number; bump(): void }>()((set) => ({
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
}));

export default function BouquetCanvas() {
  useEffect(() => {
    return () => {
      disposeProceduralKits();
      disposeFlowerMaterials();
      disposeAllAssets();
    };
  }, []);
  const live = useLiveTier();
  const render = useRenderTier();
  return (
    <Canvas
      frameloop={live.wind ? "always" : "demand"}
      dpr={live.dpr}
      shadows={render.shadowMaps ? "percentage" : false}
      gl={{ preserveDrawingBuffer: true, antialias: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
      camera={{ position: CAMERA_POSITION, fov: FOV, near: 0.1, far: 60 }}
      className="touch-none"
      aria-hidden
    >
      <Scene />
    </Canvas>
  );
}

function Scene() {
  const targetsRef = useRef<THREE.Group>(null);
  const domeRef = useRef<THREE.Mesh>(null);
  const overlayRef = useRef<THREE.Group>(null);
  const tier = useRenderTier();
  const live = useLiveTier();
  const version = useSceneVersion((s) => s.version);

  return (
    <>
      {/* Seamless studio backdrop (opaque, so post-FX and thumbnails match the live view). */}
      <color attach="background" args={[STUDIO_BACKGROUND]} />
      <StudioEnvironment tier={tier} />
      <KeyLight tier={tier} />
      <MaterialDriver />

      <Wrap tier={tier} />
      <FoliageDome ref={domeRef} tier={tier} />
      <Flowers tier={tier} />
      <SlotTargets ref={targetsRef} />
      <group ref={overlayRef}>
        <SlotMarkers />
        <PlacementPreview />
      </group>

      <GroundShadow tier={tier} version={version} />
      {tier.postFx && (
        <Suspense fallback={null}>
          <PostFx />
        </Suspense>
      )}
      <FpsGovernor tier={live} />
      <OrbitControls
        makeDefault
        target={CAMERA_TARGET}
        enablePan={false}
        minDistance={3.3}
        maxDistance={10}
        minPolarAngle={0.15}
        maxPolarAngle={Math.PI * 0.62}
        rotateSpeed={0.8}
      />
      <ViewBridge targetsRef={targetsRef} domeRef={domeRef} overlayRef={overlayRef} />
      {IS_DEV && <DevStats tier={tier} />}
    </>
  );
}

// ---------- per-frame shared uniforms + fps governor ----------

const keyWorld = new THREE.Vector3(...KEY_LIGHT_POSITION).normalize();
const upWorld = new THREE.Vector3(0, 1, 0);

function MaterialDriver() {
  useFrame(({ camera, clock }) => {
    flowerUniforms.uTime.value = clock.elapsedTime;
    flowerUniforms.uKeyDir.value.copy(keyWorld).transformDirection(camera.matrixWorldInverse);
    flowerUniforms.uUpDir.value.copy(upWorld).transformDirection(camera.matrixWorldInverse);
  });
  return null;
}

/**
 * Steps auto quality down when fps drops. With frameloop="always" (high) drei's PerformanceMonitor measures it;
 * on demand-rendered tiers only back-to-back frames (an interaction) are measured, idle gaps are not slowness.
 * The governor never steps back up within a session, so it can't flip-flop.
 */
function FpsGovernor({ tier }: { tier: QualityTier }) {
  const decline = useQuality((s) => s.decline);
  if (tier.name === "low") return null;
  if (tier.wind) {
    return <PerformanceMonitor ms={300} iterations={8} threshold={0.75} flipflops={2} bounds={(r) => (r > 90 ? [50, 90] : [38, 55])} onDecline={decline} onFallback={decline} />;
  }
  return <DemandFpsMonitor onSlow={decline} />;
}

function DemandFpsMonitor({ onSlow }: { onSlow: () => void }) {
  const samples = useRef<number[]>([]);
  const last = useRef(0);
  useFrame(() => {
    const now = performance.now();
    if (last.current) samples.current.push(now - last.current);
    last.current = now;
    if (samples.current.length >= 90) {
      if (isSlow(samples.current)) onSlow();
      samples.current = [];
    }
  });
  return null;
}

// ---------- bouquet body ----------

function useOptions() {
  return useBuilder(
    useShallow((s) => ({
      wrap: s.catalogue?.wraps.find((w) => w.id === s.design.wrapId),
      ribbon: s.catalogue?.ribbons.find((r) => r.id === s.design.ribbonId),
    })),
  );
}

/** Open paper cone with pleats (radial folds) and an uneven top edge; v1 faceted cone on the low tier. */
function pleatedCone(topR: number, bottomR: number, height: number, radial: number, pleats: number, amp: number, seed: number) {
  const g = new THREE.CylinderGeometry(topR, bottomR, height, radial, pleats ? 6 : 1, true);
  if (pleats) {
    const rng = mulberry32(seed);
    const jag = Array.from({ length: radial + 1 }, () => rng());
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const t = (v.y + height / 2) / height; // 0 bottom … 1 top
      const theta = Math.atan2(v.z, v.x);
      const fold = 1 + amp * Math.sin(theta * pleats) * (0.3 + 0.7 * t) + amp * 0.4 * Math.sin(theta * pleats * 2.3 + seed);
      v.x *= fold;
      v.z *= fold;
      if (t > 0.99) {
        const k = Math.round(((theta + Math.PI) / (Math.PI * 2)) * radial) % (radial + 1);
        v.y += (jag[k] - 0.5) * 0.12 + Math.sin(theta * 3 + seed) * 0.05;
      }
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
  }
  return g;
}

function Wrap({ tier }: { tier: QualityTier }) {
  const { wrap, ribbon } = useOptions();
  const wrapColor = wrap?.colourHex ?? "#c8a27a";
  const ribbonColor = ribbon?.colourHex ?? "#f8f1e0";
  const ribbonR = coneRadiusAt(RIBBON_Y) + 0.02;
  const coneH = CONE_TOP_Y - CONE_BOTTOM_Y;
  const low = tier.name === "low";
  const layers = useMemo(
    () =>
      low
        ? [pleatedCone(CONE_TOP_R, CONE_BOTTOM_R, coneH, 9, 0, 0, 1), pleatedCone(CONE_TOP_R * 1.06, CONE_BOTTOM_R * 1.15, coneH - 0.1, 9, 0, 0, 2)]
        : [
            pleatedCone(CONE_TOP_R, CONE_BOTTOM_R, coneH, tier.name === "high" ? 96 : 48, 11, 0.045, 1),
            pleatedCone(CONE_TOP_R * 1.07, CONE_BOTTOM_R * 1.15, coneH - 0.1, tier.name === "high" ? 96 : 48, 8, 0.06, 2),
          ],
    [low, tier.name, coneH],
  );
  useEffect(() => () => layers.forEach((g) => g.dispose()), [layers]);
  const stems = useMemo(() => {
    const rng = mulberry32(17);
    return Array.from({ length: low ? 0 : 11 }, (_, i) => {
      const a = (i / 11) * Math.PI * 2 + rng() * 0.4;
      const r = 0.03 + rng() * 0.07;
      return { pos: [Math.cos(a) * r, CONE_BOTTOM_Y - 0.3, Math.sin(a) * r] as const, rot: [(rng() - 0.5) * 0.12, 0, (rng() - 0.5) * 0.12] as const, r: 0.018 + rng() * 0.008 };
    });
  }, [low]);
  const shadow = tier.shadowMaps;
  const ribbonMat = tier.material === "physical" ? (
    <meshPhysicalMaterial color={ribbonColor} roughness={0.38} sheen={0.6} sheenRoughness={0.35} sheenColor="#ffffff" />
  ) : (
    <meshStandardMaterial color={ribbonColor} roughness={0.45} />
  );
  return (
    <group>
      {/* Two offset layers read as folded paper. */}
      <mesh geometry={layers[0]} position={[0, CONE_BOTTOM_Y + coneH / 2, 0]} castShadow={shadow} receiveShadow={shadow}>
        <meshStandardMaterial color={wrapColor} roughness={0.9} side={THREE.DoubleSide} flatShading={low} />
      </mesh>
      <mesh geometry={layers[1]} position={[0, CONE_BOTTOM_Y + coneH / 2 - 0.08, 0]} rotation={[0, Math.PI / 9, 0]} castShadow={shadow} receiveShadow={shadow}>
        <meshStandardMaterial color={wrapColor} roughness={0.95} side={THREE.DoubleSide} flatShading={low} />
      </mesh>
      {/* Stems below the wrap: a bundle of individual stems (one stub on the low tier). */}
      {low ? (
        <mesh position={[0, CONE_BOTTOM_Y - 0.3, 0]}>
          <cylinderGeometry args={[0.13, 0.1, 0.65, 8]} />
          <meshStandardMaterial color="#5f7d4a" roughness={0.8} />
        </mesh>
      ) : (
        stems.map((s, i) => (
          <mesh key={i} position={s.pos} rotation={s.rot} castShadow={shadow}>
            <cylinderGeometry args={[s.r, s.r * 0.9, 0.66, 7]} />
            <meshStandardMaterial color={i % 3 ? "#5b7a45" : "#6b8a52"} roughness={0.55} />
          </mesh>
        ))
      )}
      {/* Ribbon + bow. */}
      <mesh position={[0, RIBBON_Y, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow={shadow}>
        <torusGeometry args={[ribbonR, 0.035, low ? 6 : 12, low ? 24 : 64]} />
        {ribbonMat}
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.11, RIBBON_Y, ribbonR + 0.02]} rotation={[0, 0, side * 0.5]} scale={[1, 0.6, 0.5]} castShadow={shadow}>
          <torusGeometry args={[0.09, 0.025, low ? 5 : 10, low ? 12 : 28]} />
          {ribbonMat}
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={`tail${side}`} position={[side * 0.06, RIBBON_Y - 0.17, ribbonR + 0.03]} rotation={[0, 0, side * 0.25]} castShadow={shadow}>
          <boxGeometry args={[0.05, 0.3, 0.01]} />
          {ribbonMat}
        </mesh>
      ))}
    </group>
  );
}

const DOME_RADIUS = 0.93;
const DOME_THETA = 1.25;

/** Foliage dome (also the raycast "back stop"); balanced/high scatter instanced leaves over it. */
function FoliageDome({ ref, tier }: { ref: Ref<THREE.Mesh>; tier: QualityTier }) {
  const low = tier.name === "low";
  return (
    <>
      <mesh ref={ref} position={[0, 0, 0]} userData={{ dome: true }} receiveShadow={tier.shadowMaps}>
        <sphereGeometry args={[DOME_RADIUS, low ? 18 : 40, low ? 8 : 16, 0, Math.PI * 2, 0, DOME_THETA]} />
        <meshStandardMaterial color={low ? "#4a6a44" : "#3a5530"} roughness={0.95} flatShading={low} side={THREE.DoubleSide} />
      </mesh>
      {tier.foliage > 0 && <FoliageLeaves tier={tier} />}
    </>
  );
}

function FoliageLeaves({ tier }: { tier: QualityTier }) {
  const lod = tier.lod;
  const count = Math.round(120 * tier.foliage);
  const geometry = foliageLeaf(lod);
  const material = flowerMaterial({ tier, role: "green", vertexColors: true });
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const rng = mulberry32(99);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const n = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();
    const twist = new THREE.Quaternion();
    const tilt = new THREE.Quaternion();
    const golden = Math.PI * (3 - Math.sqrt(5));
    const cosMax = Math.cos(DOME_THETA);
    for (let i = 0; i < count; i++) {
      // Fibonacci points over the dome cap; leaves point outward and droop down the sides.
      const y = 1 - ((i + 0.5) / count) * (1 - cosMax);
      const r = Math.sqrt(1 - y * y);
      const a = i * golden;
      n.set(Math.cos(a) * r, y, Math.sin(a) * r);
      q.setFromUnitVectors(up, n);
      twist.setFromAxisAngle(up, rng() * Math.PI * 2);
      tilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.15 + rng() * 0.45);
      q.multiply(twist).multiply(tilt);
      const s = 1.1 + rng() * 0.5;
      m.compose(n.clone().multiplyScalar(DOME_RADIUS * 0.97), q, new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(i, m);
      color.setRGB(1, 1, 1).offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.12);
      mesh.setColorAt(i, color);
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  }, [count, geometry, invalidate]);
  return (
    <instancedMesh
      key={`${lod}:${count}`}
      ref={ref}
      args={[geometry, material, count]}
      castShadow={tier.shadowMaps}
      receiveShadow={tier.shadowMaps}
      raycast={() => null}
    />
  );
}

// ---------- flowers (instanced per variant + LOD) ----------

const tmpMatrix = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpLean = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpAxis = new THREE.Vector3();

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic per-slot variation (stable across renders, reloads and thumbnails). */
function slotJitter(slotId: string) {
  const rng = mulberry32(hashString(slotId));
  return {
    hue: (rng() - 0.5) * 0.024, // ±1.2 % of the hue circle
    sat: (rng() - 0.5) * 0.06, // ±3 %
    light: (rng() - 0.5) * 0.06, // ±3 %
    scale: 1 + (rng() - 0.5) * 0.12, // ±6 %
    lean: rng() * 0.09,
    leanDir: rng() * Math.PI * 2,
  };
}

function placementMatrix(slot: Slot, twist: number, scale: number, out: THREE.Matrix4, jitter?: ReturnType<typeof slotJitter>) {
  const q = orientationQuat(slot.normal, twist);
  tmpPos.set(slot.position[0], slot.position[1], slot.position[2]).multiplyScalar(0.96);
  tmpQuat.set(q[0], q[1], q[2], q[3]);
  let s = scale * FLOWER_SCALE;
  if (jitter) {
    tmpAxis.set(Math.cos(jitter.leanDir), 0, Math.sin(jitter.leanDir));
    tmpQuat.multiply(tmpLean.setFromAxisAngle(tmpAxis, jitter.lean));
    s *= jitter.scale;
  }
  tmpScale.setScalar(s);
  return out.compose(tmpPos, tmpQuat, tmpScale);
}

function Flowers({ tier }: { tier: QualityTier }) {
  const { template, placements, flowers } = useBuilder(
    useShallow((s) => ({ template: templateOf(s), placements: s.design.placements, flowers: s.catalogue?.flowers })),
  );
  const groups = useMemo(() => {
    const byVariant = new Map<string, Placement[]>();
    for (const p of placements) byVariant.set(p.flowerVariantId, [...(byVariant.get(p.flowerVariantId) ?? []), p]);
    return [...byVariant.entries()];
  }, [placements]);
  const slots = useMemo(() => new Map((template?.slots ?? []).map((s) => [s.id, s])), [template]);
  if (!template || !flowers) return null;
  const capacity = template.slots.length;
  return (
    <>
      {groups.map(([variantId, ps]) => {
        const flower = flowers.find((f) => f.id === variantId);
        if (!flower) return null;
        return <FlowerVariantGroup key={variantId} flower={flower} placements={ps} slots={slots} capacity={capacity} tier={tier} catalogue={flowers} />;
      })}
    </>
  );
}

interface GroupProps {
  flower: FlowerVariantDto;
  placements: Placement[];
  slots: Map<string, Slot>;
  capacity: number;
  tier: QualityTier;
  /** All catalogue flowers (hue-shift variants borrow a sibling albedo). */
  catalogue: FlowerVariantDto[];
}

/**
 * Progressive streaming: procedural kit → LOD2 .glb (first paint) → the tier's LOD (background). Each stage
 * shows the previous one while it suspends and falls back to it silently if it fails.
 */
function FlowerVariantGroup(props: GroupProps) {
  const { flower, tier } = props;
  const assets = flower.assets;
  const firstUrl = assets?.lod2Url ?? (USE_V1_GLB_MODELS && flower.modelUrl ? flower.modelUrl : null);
  const targetUrl = lodUrl(assets, tier.lod) ?? firstUrl;
  const [firstReady, setFirstReady] = useState<string | null>(null);

  const procedural = <VariantInstances {...props} kit={proceduralKit(flower.flowerTypeName, tier.lod)} textured={false} />;
  if (!firstUrl && !targetUrl) return procedural;

  const first = firstUrl ? (
    <ErrorBoundary key={firstUrl} fallback={procedural}>
      <Suspense fallback={procedural}>
        <GlbVariant {...props} url={firstUrl} onReady={setFirstReady} />
      </Suspense>
    </ErrorBoundary>
  ) : (
    procedural
  );
  // Start the higher LOD only once LOD2 is on screen (first paint stays small).
  if (!targetUrl || targetUrl === firstUrl || (firstUrl && firstReady !== firstUrl)) return first;
  return (
    <ErrorBoundary key={targetUrl} fallback={first}>
      <Suspense fallback={first}>
        <GlbVariant {...props} url={targetUrl} />
      </Suspense>
    </ErrorBoundary>
  );
}

function GlbVariant(props: GroupProps & { url: string; onReady?: (url: string) => void }) {
  const { url, onReady, flower, tier } = props;
  const gl = useThree((s) => s.gl);
  const gltf = useFlowerGltf(url, gl);
  const a = flower.assets;
  // Shared per-type maps + per-colour albedo (all optional; any failure falls back to the previous stage).
  const look = effectiveAlbedo(flower, props.catalogue);
  const albedo = useAssetTexture(look.url, "color", gl, tier);
  const normalMap = useAssetTexture(a?.normalMapUrl, "data", gl, tier);
  const roughnessMap = useAssetTexture(a?.roughnessMapUrl, "data", gl, tier);
  const aoMap = useAssetTexture(a?.aoMapUrl, "data", gl, tier);
  const thicknessMap = useAssetTexture(a?.thicknessMapUrl, "data", gl, tier);
  const maskMap = useAssetTexture(a?.maskMapUrl, "data", gl, tier);
  const kit = useMemo(() => glbToKit(gltf.scene, url), [gltf.scene, url]);
  useEffect(() => () => kit.parts.forEach((p) => p.geometry.dispose()), [kit]);
  useEffect(() => {
    onReady?.(url);
  }, [onReady, url]);
  // Reference-count the model and textures; unused ones are disposed after a delay.
  useEffect(() => {
    const texUrls = [look.url, a?.normalMapUrl, a?.roughnessMapUrl, a?.aoMapUrl, a?.thicknessMapUrl, a?.maskMapUrl].filter(
      (u): u is string => !!u,
    );
    retainAsset(`glb:${url}`);
    texUrls.forEach((u) => retainAsset(`tex:${u}`));
    const scene = gltf.scene;
    return () => {
      releaseAsset(`glb:${url}`, () => disposeGltf(url, scene));
      texUrls.forEach((u) => releaseAsset(`tex:${u}`, () => disposeTexture(u)));
    };
  }, [url, gltf.scene, look.url, a?.normalMapUrl, a?.roughnessMapUrl, a?.aoMapUrl, a?.thicknessMapUrl, a?.maskMapUrl]);

  const overrides = { albedo, normalMap, roughnessMap, aoMap, thicknessMap, maskMap };
  return <VariantInstances {...props} kit={kit} textured overrides={overrides} hueShiftDeg={look.hueShiftDeg} />;
}

interface MapOverrides {
  albedo: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  aoMap: THREE.Texture | null;
  thicknessMap: THREE.Texture | null;
  maskMap: THREE.Texture | null;
}

const tmpColor = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

function VariantInstances({
  flower,
  placements,
  slots,
  capacity,
  kit,
  tier,
  textured,
  overrides,
  hueShiftDeg,
}: GroupProps & { kit: Kit; textured: boolean; overrides?: MapOverrides; hueShiftDeg?: number | null }) {
  const invalidate = useThree((s) => s.invalidate);
  const bump = useSceneVersion((s) => s.bump);
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const hasAlbedo = !!overrides?.albedo || kit.parts.some((p) => p.role === "petal" && p.maps?.map);
  const hueShift = hueShiftDeg ?? null;
  // With a real albedo texture the colour comes from the texture; instance colour is only the jitter.
  const tintPetals = !(textured && hasAlbedo);

  const materials = kit.parts.map((p) =>
    flowerMaterial({
      tier,
      role: p.role,
      vertexColors: !!p.geometry.attributes.color,
      color: p.geometry.attributes.color ? undefined : p.role === "petal" && tintPetals ? "#ffffff" : p.color,
      maps: {
        map: p.role === "petal" ? (overrides?.albedo ?? p.maps?.map) : p.maps?.map,
        normalMap: overrides?.normalMap ?? p.maps?.normalMap,
        roughnessMap: overrides?.roughnessMap ?? p.maps?.roughnessMap,
        aoMap: overrides?.aoMap ?? p.maps?.aoMap,
        thicknessMap: p.role === "petal" ? overrides?.thicknessMap : null,
        maskMap: p.role === "petal" ? overrides?.maskMap : null,
      },
      hueShiftDeg: p.role === "petal" ? hueShift : null,
    }),
  );
  const materialKey = materials.map((m) => m.uuid).join(",");

  useLayoutEffect(() => {
    const scale = SIZE_SCALE[flower.sizeClass] ?? 1;
    const variantColor = new THREE.Color(flower.colourHex);
    kit.parts.forEach((part, pi) => {
      const mesh = meshes.current[pi];
      if (!mesh) return;
      let i = 0;
      for (const p of placements) {
        const slot = slots.get(p.slotId);
        if (!slot) continue;
        const j = slotJitter(p.slotId);
        mesh.setMatrixAt(i, placementMatrix(slot, p.twist, scale, tmpMatrix, j));
        const base = part.role === "petal" && tintPetals ? variantColor : WHITE;
        tmpColor.copy(base).offsetHSL(j.hue, j.sat, j.light * (part.role === "petal" ? 1 : 0.6));
        mesh.setColorAt(i, tmpColor);
        i++;
      }
      mesh.count = i;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    bump();
    invalidate();
  }, [placements, slots, flower.sizeClass, flower.colourHex, kit, materialKey, tintPetals, invalidate, bump]);

  const shadow = tier.shadowMaps;
  return (
    <>
      {kit.parts.map((part, i) => (
        <instancedMesh
          key={`${kit.id}:${i}:${materials[i].uuid}`}
          ref={(m) => {
            meshes.current[i] = m;
          }}
          args={[part.geometry, materials[i], capacity]}
          frustumCulled={false}
          castShadow={shadow}
          receiveShadow={shadow}
          raycast={() => null}
        />
      ))}
    </>
  );
}

// ---------- slot targets, markers, preview ----------

function SlotTargets({ ref }: { ref: Ref<THREE.Group> }) {
  const slots = useBuilder((s) => templateOf(s)?.slots);
  const geometry = useMemo(() => new THREE.SphereGeometry(1, 8, 6), []);
  const material = useMemo(() => new THREE.MeshBasicMaterial({ visible: false }), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return (
    <group ref={ref}>
      {slots?.map((s) => (
        <mesh
          key={s.id}
          position={s.position}
          scale={SLOT_TARGET_RADIUS[s.ring]}
          geometry={geometry}
          material={material}
          userData={{ slotId: s.id }}
        />
      ))}
    </group>
  );
}

const ringQuat = (slot: Slot) => {
  const q = orientationQuat(slot.normal, 0);
  return new THREE.Quaternion(q[0], q[1], q[2], q[3]).multiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2),
  );
};

function SlotMarkers() {
  const { template, validFree, hovered, selected, placed } = useBuilder(
    useShallow((s) => {
      const flower = activeFlowerOf(s);
      return {
        template: templateOf(s),
        validFree: flower ? slotsAccepting(s, flower, true).map((x) => x.id).join(",") : "",
        hovered: s.hoveredSlotId,
        selected: s.selectedSlotId,
        placed: s.design.placements.map((p) => p.slotId).join(","),
      };
    }),
  );
  const ring = useMemo(() => new THREE.RingGeometry(0.11, 0.15, 24), []);
  const disc = useMemo(() => new THREE.CircleGeometry(0.11, 24), []);
  useEffect(
    () => () => {
      ring.dispose();
      disc.dispose();
    },
    [ring, disc],
  );
  if (!template) return null;
  const valid = new Set(validFree ? validFree.split(",") : []);
  const occupied = new Set(placed ? placed.split(",") : []);
  return (
    <>
      {template.slots.map((slot) => {
        const isValid = valid.has(slot.id);
        const isHover = hovered === slot.id;
        const isSelected = selected === slot.id;
        if (!isValid && !isHover && !isSelected) return null;
        // Rings over placed flowers float above the bloom.
        const lift = occupied.has(slot.id) ? 1.2 : 1.03;
        const pos = slot.position.map((v) => v * lift) as [number, number, number];
        const color = isSelected ? "#ffffff" : isHover ? "#facc15" : "#f43f5e";
        return (
          <group key={slot.id} position={pos} quaternion={ringQuat(slot)} scale={isHover || isSelected ? 1.35 : 1}>
            <mesh geometry={ring} renderOrder={2}>
              <meshBasicMaterial color={color} transparent opacity={0.95} toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
            {isHover && isValid && (
              <mesh geometry={disc} renderOrder={1}>
                <meshBasicMaterial color={color} transparent opacity={0.35} toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
}

/** Translucent "ghost" of the active flower on the hovered free slot (cheap LOD2 procedural kit). */
function PlacementPreview() {
  const { flower, slot, free } = useBuilder(
    useShallow((s) => {
      const f = activeFlowerOf(s);
      const slot = templateOf(s)?.slots.find((x) => x.id === s.hoveredSlotId);
      return {
        flower: f,
        slot,
        free: !!slot && !!f && slot.accepts.includes(f.sizeClass) && !s.design.placements.some((p) => p.slotId === slot.id),
      };
    }),
  );
  const kit = flower ? proceduralKit(flower.flowerTypeName, 2) : null;
  const materials = useMemo(
    () =>
      kit && flower
        ? kit.parts.map((p) => {
            const m = new THREE.MeshStandardMaterial({
              color: p.role === "petal" ? flower.colourHex : "#ffffff",
              vertexColors: true,
              transparent: true,
              opacity: 0.55,
              depthWrite: false,
              side: THREE.DoubleSide,
            });
            return m;
          })
        : [],
    [kit, flower],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const matrix = useMemo(
    () => (flower && slot ? placementMatrix(slot, 0, SIZE_SCALE[flower.sizeClass] ?? 1, new THREE.Matrix4()) : null),
    [flower, slot],
  );
  if (!flower || !slot || !free || !matrix || !kit) return null;
  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      {kit.parts.map((p, i) => (
        <mesh key={i} geometry={p.geometry} material={materials[i]} raycast={() => null} />
      ))}
    </group>
  );
}

// ---------- dev stats ----------

/** Dev only: log triangle counts / draw calls once per tier (documented in the Phase 8 report). */
function DevStats({ tier }: { tier: QualityTier }) {
  const { gl, scene, camera } = useThree();
  const stems = useBuilder((s) => s.design.placements.length);
  const logged = useRef(new Set<string>());
  useEffect(() => {
    logKitBudgets(tier.lod);
    const key = `${tier.name}:${stems > 0}`;
    if (stems === 0 || logged.current.has(key)) return;
    const t = setTimeout(() => {
      logged.current.add(key);
      const auto = gl.info.autoReset;
      gl.info.autoReset = false;
      gl.info.reset();
      gl.render(scene, camera);
      const { triangles, calls } = gl.info.render;
      gl.info.autoReset = auto;
      let flowerTris = 0;
      scene.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        if (m.isInstancedMesh) flowerTris += geometryTriangles(m.geometry) * m.count;
      });
      console.info(
        `[builder] tier "${tier.name}": ${stems} stems, ${triangles.toLocaleString()} triangles/frame, ${calls} draw calls (instanced: ${flowerTris.toLocaleString()} tris)`,
      );
    }, 1500);
    return () => clearTimeout(t);
  }, [tier, stems, gl, scene, camera]);
  return null;
}

// ---------- bridge: picking, taps, hover, thumbnail ----------

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function ViewBridge({
  targetsRef,
  domeRef,
  overlayRef,
}: {
  targetsRef: RefObject<THREE.Group | null>;
  domeRef: RefObject<THREE.Mesh | null>;
  overlayRef: RefObject<THREE.Group | null>;
}) {
  const { gl, camera, scene, invalidate } = useThree();
  const controls = useThree((s) => s.controls) as unknown as { update(): void } | null;

  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    const contains = (x: number, y: number) => {
      const r = el.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };

    const pick = (x: number, y: number, candidates: ReadonlySet<string>, snap: number) => {
      if (!contains(x, y) || candidates.size === 0) return null;
      const r = el.getBoundingClientRect();
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      // 1) Exact hit on an invisible slot sphere (stop at the dome so back slots can't be picked).
      const objects: THREE.Object3D[] = [...(targetsRef.current?.children ?? [])];
      if (domeRef.current) objects.push(domeRef.current);
      for (const hit of raycaster.intersectObjects(objects, false)) {
        if (hit.object.userData.dome) break;
        const id = hit.object.userData.slotId as string | undefined;
        if (id && candidates.has(id)) return id;
      }
      // 2) Forgiving snap: nearest candidate slot to the ray.
      const slots = templateOf(useBuilder.getState())?.slots ?? [];
      const { origin, direction } = raycaster.ray;
      return (
        nearestSlotToRay(slots, [origin.x, origin.y, origin.z], [direction.x, direction.y, direction.z], {
          candidates,
          maxDistance: snap,
        })?.id ?? null
      );
    };

    /**
     * Order thumbnail (§8.7): 1024×1024, fixed camera, at the best tier the device can manage (a single still
     * frame can afford more than live rendering), including post-FX when that tier has them.
     */
    const capture = async () => {
      const best = thumbnailTier();
      const boosted = best !== renderTierName(useQuality.getState());
      if (boosted) {
        useQuality.getState().setCaptureTier(best);
        if (TIERS[best].postFx) await Promise.race([loadPostFx(), new Promise((r) => setTimeout(r, 4000))]);
        // Let React commit the tier change (materials, LOD, shadows) and the composer mount.
        for (let i = 0; i < 6 || (TIERS[best].postFx && !fxBridge.composer && i < 30); i++) {
          invalidate();
          await nextFrame();
        }
      }
      const cam = camera as THREE.PerspectiveCamera;
      const prev = { pos: cam.position.clone(), quat: cam.quaternion.clone(), aspect: cam.aspect, dpr: gl.getPixelRatio() };
      const size = gl.getSize(new THREE.Vector2());
      const overlay = overlayRef.current;
      const composer = TIERS[renderTierName(useQuality.getState())].postFx ? fxBridge.composer : null;
      let url: string | null = null;
      try {
        if (overlay) overlay.visible = false;
        cam.position.set(...THUMB_CAMERA);
        cam.lookAt(...THUMB_TARGET);
        cam.aspect = 1;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        gl.setPixelRatio(1);
        gl.setSize(THUMB_SIZE, THUMB_SIZE, false);
        if (composer) {
          composer.setSize(THUMB_SIZE, THUMB_SIZE, false);
          composer.render();
        } else gl.render(scene, cam);
        const src = gl.domElement;
        url = encodeThumbnail((ctx, s) => ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, s, s), THUMB_SIZE);
        if (IS_DEV) console.info(`[builder] thumbnail ${THUMB_SIZE}² at "${renderTierName(useQuality.getState())}"${composer ? " with post-FX" : ""}`);
      } finally {
        gl.setPixelRatio(prev.dpr);
        gl.setSize(size.x, size.y, false);
        composer?.setSize(size.x, size.y, false);
        cam.position.copy(prev.pos);
        cam.quaternion.copy(prev.quat);
        cam.aspect = prev.aspect;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        if (overlay) overlay.visible = true;
        if (boosted) useQuality.getState().setCaptureTier(null);
        controls?.update();
        invalidate();
      }
      return url;
    };

    const unregister = registerView({
      contains,
      pickSlot: (x, y, candidates) => pick(x, y, candidates, 0.4),
      capture,
    });

    // Tap vs orbit-drag: a tap is a short press that barely moves.
    let down: { id: number; x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onUp = (e: PointerEvent) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 600;
      down = null;
      if (moved > 6 || !quick) return;
      const s = useBuilder.getState();
      if (s.draggingFlowerId) return;
      const id = pick(e.clientX, e.clientY, tapCandidates(s), 0.22);
      if (id) s.activateSlot(id);
      else if (!s.selectedFlowerId) s.selectSlot(null);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons !== 0) return;
      const s = useBuilder.getState();
      if (s.draggingFlowerId) return;
      const id = pick(e.clientX, e.clientY, tapCandidates(s), 0.22);
      s.setHovered(id);
      el.style.cursor = id ? "pointer" : "grab";
    };
    const onLeave = () => {
      const s = useBuilder.getState();
      if (!s.draggingFlowerId) s.setHovered(null);
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      unregister();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [gl, camera, scene, invalidate, controls, targetsRef, domeRef, overlayRef]);

  // Any store change may change the picture; rendering on demand needs a nudge.
  useEffect(() => useBuilder.subscribe(() => invalidate()), [invalidate]);
  useEffect(() => useQuality.subscribe(() => invalidate()), [invalidate]);
  return null;
}
