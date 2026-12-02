/**
 * Realistic flower asset loading (§8.3–8.5): meshopt-compressed .glb LODs through drei's useGLTF, KTX2 textures
 * through three's KTX2Loader (Basis transcoder served from /basis/), plus plain PNG/JPG/WebP textures.
 *
 * The Basis transcoder in apps/web/public/basis/ is a plain copy of three/examples/jsm/libs/basis
 * (basis_transcoder.js + .wasm). Refresh it whenever three is upgraded — see public/basis/README.md.
 *
 * GPU resources are reference counted per URL: when nothing uses a model/texture for DISPOSE_DELAY_MS it is
 * disposed and dropped from the loader caches (re-adding the flower reloads it from the HTTP cache).
 */
import { use } from "react";
import * as THREE from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { useGLTF } from "@react-three/drei";
import type { FlowerAssetsDto } from "@bloom/shared";
import { tierTextureUrl, type QualityTier } from "@/lib/builder/quality";

export const BASIS_PATH = "/basis/";
const DISPOSE_DELAY_MS = 30_000;

let ktx2: KTX2Loader | null = null;
let ktx2Renderer: THREE.WebGLRenderer | null = null;

export function getKtx2Loader(gl: THREE.WebGLRenderer): KTX2Loader {
  if (!ktx2 || ktx2Renderer !== gl) {
    ktx2?.dispose();
    ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(gl);
    ktx2Renderer = gl;
  }
  return ktx2;
}

export function disposeKtx2Loader() {
  ktx2?.dispose();
  ktx2 = null;
  ktx2Renderer = null;
}

// ---------- textures ----------

type TextureKind = "color" | "data";
const textures = new Map<string, Promise<THREE.Texture>>();
const loadedTextures = new Map<string, THREE.Texture>();

function loadTexture(url: string, kind: TextureKind, gl: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const key = `${kind}:${url}`;
  let p = textures.get(key);
  if (!p) {
    const isKtx2 = /\.ktx2(\?|$)/i.test(url);
    p = (isKtx2 ? getKtx2Loader(gl).loadAsync(url) : new THREE.TextureLoader().loadAsync(url)).then((t) => {
      // KTX2 carries its colour space in the file; plain images need it set.
      if (!isKtx2) t.colorSpace = kind === "color" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.flipY = false; // glTF UV convention
      t.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
      t.needsUpdate = true;
      loadedTextures.set(key, t);
      return t;
    });
    textures.set(key, p);
  }
  return p;
}

const tiered = new Map<string, Promise<THREE.Texture>>();

/** Tier variant (`_2k` / `_512`) first, the stored 1K url if that fails. */
function loadTierTexture(url: string, kind: TextureKind, gl: THREE.WebGLRenderer, tier: QualityTier): Promise<THREE.Texture> {
  const variant = tierTextureUrl(url, tier);
  if (variant === url) return loadTexture(url, kind, gl);
  const key = `${kind}:${variant}|${url}`;
  let p = tiered.get(key);
  if (!p) {
    p = loadTexture(variant, kind, gl).catch(() => {
      textures.delete(`${kind}:${variant}`);
      return loadTexture(url, kind, gl);
    });
    tiered.set(key, p);
  }
  return p;
}

/** Suspends until the texture is loaded (throws on failure → caller's ErrorBoundary falls back). */
export function useAssetTexture(url: string | null | undefined, kind: TextureKind, gl: THREE.WebGLRenderer, tier: QualityTier) {
  if (!url) return null;
  return use(loadTierTexture(url, kind, gl, tier));
}

// ---------- models ----------

export function useFlowerGltf(url: string, gl: THREE.WebGLRenderer) {
  return useGLTF(url, false, true, (loader) => {
    // three-stdlib's GLTFLoader types its KTX2 hook against its own KTX2Loader; the three one is compatible.
    (loader as unknown as { setKTX2Loader(l: KTX2Loader): void }).setKTX2Loader(getKtx2Loader(gl));
  });
}

/** Asset URL for the tier's LOD, falling back to the nearest lower-detail LOD that exists. */
export function lodUrl(assets: FlowerAssetsDto | null | undefined, lod: 0 | 1 | 2): string | null {
  if (!assets) return null;
  const urls = [assets.lod0Url, assets.lod1Url, assets.lod2Url];
  for (let l = lod; l <= 2; l++) if (urls[l]) return urls[l];
  return null;
}

// ---------- reference counting / disposal ----------

const refs = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function retainAsset(key: string) {
  refs.set(key, (refs.get(key) ?? 0) + 1);
  const t = timers.get(key);
  if (t) {
    clearTimeout(t);
    timers.delete(key);
  }
}

export function releaseAsset(key: string, dispose: () => void) {
  const n = (refs.get(key) ?? 1) - 1;
  if (n > 0) {
    refs.set(key, n);
    return;
  }
  refs.delete(key);
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      if (!refs.has(key)) dispose();
    }, DISPOSE_DELAY_MS),
  );
}

export function disposeGltf(url: string, scene: THREE.Object3D) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
  useGLTF.clear(url);
}

/** Dispose a texture url and its tier variants. */
export function disposeTexture(url: string) {
  const urls = new Set([url, tierTextureUrl(url, { textureSize: 2048 }), tierTextureUrl(url, { textureSize: 512 })]);
  for (const u of urls)
    for (const kind of ["color", "data"] as const) {
      const key = `${kind}:${u}`;
      loadedTextures.get(key)?.dispose();
      loadedTextures.delete(key);
      textures.delete(key);
    }
  for (const key of [...tiered.keys()]) if (key.endsWith(`|${url}`)) tiered.delete(key);
}

/** Canvas unmount: dispose everything that is still cached. */
export function disposeAllAssets() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  refs.clear();
  for (const t of loadedTextures.values()) t.dispose();
  loadedTextures.clear();
  textures.clear();
  tiered.clear();
  disposeKtx2Loader();
}
