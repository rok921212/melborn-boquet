"use client";

/**
 * Admin live preview of a flower type's Phase 8 assets (PROJECT_PLAN_v2 §8.4): the chosen LOD on a turntable with
 * a colour variant's albedo or hue shift (through the mask) applied, plus the shared normal/roughness/AO maps.
 * Loaded only through ./lazy (next/dynamic, ssr: false), so three.js never runs on the server.
 *
 * This is an approximation of the builder material (no fake translucency / post-FX); it is meant to check that
 * files load, UVs line up, the albedo/mask are right and the triangle counts match the tier targets.
 */
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bounds, OrbitControls, useGLTF } from "@react-three/drei";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { FlowerTypeAssets, LodKey, VariantAssets } from "./budgets";

/** Basis transcoder copied into apps/web/public/basis (shared with the builder). */
const BASIS_PATH = "/basis/";

export interface PreviewStats {
  triangles: number;
  meshes: number;
}

export interface FlowerAssetPreviewProps {
  type: FlowerTypeAssets;
  /** The variant whose albedo / hue shift to show; null = the type's own material, tinted grey. */
  variant: VariantAssets | null;
  /** Live (unsaved) hue shift from the slider; falls back to variant.hueShiftDeg. */
  hueShiftDeg?: number | null;
  lod: LodKey | "modelUrl";
  height?: number;
  onStats?: (stats: PreviewStats | null) => void;
}

// ---------------------------------------------------------------- texture loading

let ktx2Loader: KTX2Loader | null = null;
function getKtx2Loader(gl: THREE.WebGLRenderer): KTX2Loader {
  if (!ktx2Loader) {
    ktx2Loader = new KTX2Loader().setTranscoderPath(BASIS_PATH);
    ktx2Loader.detectSupport(gl);
  }
  return ktx2Loader;
}

const isKtx2 = (url: string) => /\.ktx2(\?|#|$)/i.test(url);

async function loadTexture(url: string, srgb: boolean, gl: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const tex = isKtx2(url) ? await getKtx2Loader(gl).loadAsync(url) : await new THREE.TextureLoader().loadAsync(url);
  tex.flipY = false; // glTF UV convention (KTX2 is already stored that way)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

type TexKey = "albedo" | "normal" | "roughness" | "ao" | "mask";
type TexMap = Partial<Record<TexKey, THREE.Texture>>;

/** Loads the given textures (without Suspense, so a missing map only shows a warning). */
function useTextures(urls: Partial<Record<TexKey, string | null | undefined>>) {
  const gl = useThree((s) => s.gl);
  const [state, setState] = useState<{ key: string; textures: TexMap; errors: string[] }>({ key: "", textures: {}, errors: [] });
  const key = JSON.stringify(urls);

  useEffect(() => {
    let cancelled = false;
    const entries = (Object.entries(JSON.parse(key)) as [TexKey, string | null][]).filter(([, u]) => Boolean(u));
    const loaded: TexMap = {};
    const errors: string[] = [];
    Promise.all(
      entries.map(async ([k, url]) => {
        try {
          loaded[k] = await loadTexture(url!, k === "albedo", gl);
        } catch (e) {
          errors.push(`${k}: ${(e as Error).message || "failed to load"}`);
        }
      }),
    ).then(() => {
      if (cancelled) {
        for (const t of Object.values(loaded)) t?.dispose();
        return;
      }
      setState({ key, textures: loaded, errors });
    });
    return () => {
      cancelled = true;
    };
  }, [key, gl]);

  // Dispose textures that are replaced.
  const prev = useRef<TexMap>({});
  useEffect(() => {
    const old = prev.current;
    prev.current = state.textures;
    for (const t of Object.values(old)) if (t && !Object.values(state.textures).includes(t)) t.dispose();
  }, [state.textures]);
  useEffect(() => () => Object.values(prev.current).forEach((t) => t?.dispose()), []);

  return { ...state, ready: state.key === key };
}

// ---------------------------------------------------------------- material

const HUE_GLSL = /* glsl */ `
uniform float uHueShift;
uniform float uHasMask;
uniform sampler2D uMask;
vec3 bloomHueRotate(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}
`;

function makeMaterial(textures: TexMap, colourHex: string | null, hueDeg: number): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: textures.albedo ? 0xffffff : new THREE.Color(colourHex ?? "#d9d4cc"),
    map: textures.albedo ?? null,
    normalMap: textures.normal ?? null,
    roughnessMap: textures.roughness ?? null,
    aoMap: textures.ao ?? null,
    roughness: textures.roughness ? 1 : 0.55,
    metalness: 0,
    sheen: 0.7,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color("#fff4f4"),
    side: THREE.DoubleSide,
    alphaTest: textures.albedo ? 0.5 : 0,
  });
  if (hueDeg) {
    const hue = (hueDeg * Math.PI) / 180;
    const mask = textures.mask && textures.albedo ? textures.mask : null;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHueShift = { value: hue };
      shader.uniforms.uHasMask = { value: mask ? 1 : 0 };
      shader.uniforms.uMask = { value: mask };
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${HUE_GLSL}`).replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          float hueMask = 1.0;
          #ifdef USE_MAP
            if (uHasMask > 0.5) hueMask = texture2D(uMask, vMapUv).r;
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb, max(bloomHueRotate(diffuseColor.rgb, uHueShift), 0.0), hueMask);
        }`,
      );
    };
    mat.customProgramCacheKey = () => `bloom-hue-${mask ? 1 : 0}`;
  }
  return mat;
}

// ---------------------------------------------------------------- model

function countTriangles(root: THREE.Object3D): PreviewStats {
  let triangles = 0;
  let meshes = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const g = mesh.geometry;
    const n = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
    triangles += Math.floor(n / 3) * ((mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1);
  });
  return { triangles, meshes };
}

function Model({
  url,
  textures,
  colourHex,
  hueDeg,
  onStats,
}: {
  url: string;
  textures: TexMap;
  colourHex: string | null;
  hueDeg: number;
  onStats?: (s: PreviewStats | null) => void;
}) {
  const gltf = useGLTF(url); // meshopt + draco decoding built in
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const material = useMemo(() => makeMaterial(textures, colourHex, hueDeg), [textures, colourHex, hueDeg]);

  useEffect(() => {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.material = material;
    });
    return () => material.dispose();
  }, [scene, material]);

  useEffect(() => {
    onStats?.(countTriangles(scene));
    return () => onStats?.(null);
  }, [scene, onStats]);

  const turntable = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (turntable.current) turntable.current.rotation.y += delta * 0.5;
  });

  return (
    <group ref={turntable}>
      <primitive object={scene} />
    </group>
  );
}

function TexturedScene({ type, variant, hueShiftDeg, url, onStats, onTextureErrors }: Omit<FlowerAssetPreviewProps, "lod" | "height"> & { url: string; onTextureErrors: (e: string[]) => void }) {
  const { textures, errors, ready } = useTextures({
    albedo: variant?.albedoUrl,
    normal: type.normalMapUrl,
    roughness: type.roughnessMapUrl,
    ao: type.aoMapUrl,
    mask: type.maskMapUrl,
  });
  useEffect(() => onTextureErrors(errors), [errors, onTextureErrors]);
  const hue = hueShiftDeg ?? variant?.hueShiftDeg ?? 0;
  if (!ready) return null;
  return (
    <Bounds fit clip observe margin={1.25}>
      <Model url={url} textures={textures} colourHex={variant?.colourHex ?? null} hueDeg={hue} onStats={onStats} />
    </Bounds>
  );
}

// ---------------------------------------------------------------- error boundary + public component

class PreviewErrorBoundary extends Component<{ children: ReactNode; resetKey: string; fallback: (e: Error) => ReactNode }, { error: Error | null; key: string }> {
  state: { error: Error | null; key: string } = { error: null, key: this.props.resetKey };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { error: Error | null; key: string }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }
  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}

export default function FlowerAssetPreview({ type, variant, hueShiftDeg, lod, height = 320, onStats }: FlowerAssetPreviewProps) {
  const url = (lod === "modelUrl" ? type.modelUrl : type[lod]) || null;
  const [textureErrors, setTextureErrors] = useState<string[]>([]);

  if (!url) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 bg-stone-50 text-center text-sm text-stone-500" style={{ height }}>
        <p className="font-medium text-stone-700">No model uploaded</p>
        <p className="mt-1 max-w-64 text-xs">Upload a .glb for this LOD to preview it. The builder draws a procedural flower until then.</p>
      </div>
    );
  }

  return (
    <div>
      <PreviewErrorBoundary
        resetKey={url}
        fallback={(e) => (
          <div role="alert" className="flex flex-col items-center justify-center rounded-lg border border-red-200 bg-red-50 p-4 text-center text-sm text-red-800" style={{ height }}>
            <p className="font-medium">Couldn&apos;t load this model</p>
            <p className="mt-1 break-all text-xs">{e.message}</p>
          </div>
        )}
      >
        <div className="overflow-hidden rounded-lg border border-stone-200 bg-gradient-to-b from-stone-50 to-stone-200" style={{ height }}>
          <Canvas
            dpr={[1, 2]}
            camera={{ fov: 30, position: [0, 0.6, 1.4], near: 0.01, far: 50 }}
            gl={{ antialias: true, toneMapping: THREE.AgXToneMapping }}
            aria-label="3D preview of the flower model"
          >
            <hemisphereLight args={["#ffffff", "#c9c2b8", 1.1]} />
            <directionalLight position={[2, 4, 2]} intensity={2} />
            <directionalLight position={[-2, 1, -3]} intensity={0.8} color="#ffe9e0" />
            <Suspense fallback={null}>
              <TexturedScene type={type} variant={variant} hueShiftDeg={hueShiftDeg} url={url} onStats={onStats} onTextureErrors={setTextureErrors} />
            </Suspense>
            <OrbitControls makeDefault enablePan={false} />
          </Canvas>
        </div>
      </PreviewErrorBoundary>
      {textureErrors.length ? (
        <p role="alert" className="mt-1 text-xs text-amber-700">
          Some textures didn&apos;t load: {textureErrors.join("; ")}
        </p>
      ) : null}
    </div>
  );
}
