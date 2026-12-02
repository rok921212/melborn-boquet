"use client";

/**
 * Product-photo studio for the bouquet (§8.2, §8.6): a soft studio environment, one soft key light and a
 * ground shadow per quality tier.
 *
 * Environment: by default a procedural studio built from drei <Lightformer>s (big overhead softbox, key strip,
 * cool fill, warm floor bounce) rendered once into a cube map — no network, no HDRI file. If
 * NEXT_PUBLIC_BUILDER_HDRI_URL is set, the high tier lazily loads that HDRI instead (falls back silently).
 */
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { AccumulativeShadows, ContactShadows, Environment, Lightformer, RandomizedLight } from "@react-three/drei";
import type { QualityTier } from "@/lib/builder/quality";
import { ErrorBoundary } from "./ErrorBoundary";

const HDRI_URL = process.env.NEXT_PUBLIC_BUILDER_HDRI_URL;

export const GROUND_Y = -2.12;
/** Key light position (world); materials read its direction for the translucency term. */
export const KEY_LIGHT_POSITION: [number, number, number] = [3.2, 6, 3.4];

function ProceduralStudio({ resolution }: { resolution: number }) {
  return (
    <Environment resolution={resolution} frames={1} environmentIntensity={0.85}>
      <color attach="background" args={["#6f6a63"]} />
      {/* Overhead softbox */}
      <Lightformer form="rect" intensity={2.2} color="#fffaf2" position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[10, 10, 1]} />
      {/* Key strip, front-right (matches the directional key light) */}
      <Lightformer form="rect" intensity={3.2} color="#fff3e4" position={[4, 3, 4]} scale={[3, 6, 1]} target={[0, 0, 0]} />
      {/* Cool fill, left */}
      <Lightformer form="rect" intensity={1.1} color="#e8f0ff" position={[-5, 2, 1]} scale={[4, 5, 1]} target={[0, 0, 0]} />
      {/* Rim, behind — gives petals backlight to glow through */}
      <Lightformer form="rect" intensity={1.6} color="#fff6ee" position={[-1, 3, -5]} scale={[6, 3, 1]} target={[0, 0, 0]} />
      {/* Warm floor bounce */}
      <Lightformer form="circle" intensity={0.6} color="#f1dcc2" position={[0, -4, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={8} />
    </Environment>
  );
}

export function StudioEnvironment({ tier }: { tier: QualityTier }) {
  const procedural = <ProceduralStudio resolution={tier.envResolution} />;
  if (!HDRI_URL || tier.name !== "high") return procedural;
  return (
    <ErrorBoundary fallback={procedural}>
      <Suspense fallback={procedural}>
        <Environment files={HDRI_URL} environmentIntensity={0.9} />
      </Suspense>
    </ErrorBoundary>
  );
}

export function KeyLight({ tier }: { tier: QualityTier }) {
  return (
    <directionalLight
      position={KEY_LIGHT_POSITION}
      intensity={1.6}
      color="#fff4e6"
      castShadow={tier.shadowMaps}
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.025}
      shadow-radius={4}
      shadow-camera-left={-2.6}
      shadow-camera-right={2.6}
      shadow-camera-top={2.6}
      shadow-camera-bottom={-2.6}
      shadow-camera-near={1}
      shadow-camera-far={16}
    />
  );
}

interface AccumulativeApi {
  reset(): void;
  update(frames?: number): void;
  blend: number;
}

/**
 * Ground shadow per tier. `version` changes whenever the bouquet's geometry changes; contact/accumulative
 * shadows are recomputed then (they're static between changes, so idle frames cost nothing).
 */
export function GroundShadow({ tier, version }: { tier: QualityTier; version: number }) {
  if (tier.shadows === "accumulative") return <SoftShadows version={version} />;
  if (tier.shadows === "contact") {
    return (
      <ContactShadows
        key={version}
        position={[0, GROUND_Y, 0]}
        opacity={0.55}
        scale={4.5}
        blur={2.5}
        far={2.6}
        resolution={512}
        frames={1}
        color="#3b2f25"
      />
    );
  }
  return <BlobShadow />;
}

function SoftShadows({ version }: { version: number }) {
  const ref = useRef<AccumulativeApi>(null);
  const invalidate = useThree((s) => s.invalidate);
  const first = useRef(true);
  useEffect(() => {
    // Mount computes once by itself; afterwards recompute when the bouquet changes.
    if (first.current) {
      first.current = false;
      return;
    }
    const api = ref.current;
    if (!api) return;
    api.reset();
    api.update(api.blend);
    invalidate();
  }, [version, invalidate]);
  return (
    <AccumulativeShadows
      ref={ref as never}
      position={[0, GROUND_Y + 0.002, 0]}
      frames={40}
      temporal={false}
      scale={16}
      opacity={0.85}
      alphaTest={0.82}
      color="#4a3c30"
      colorBlend={1.6}
      resolution={1024}
    >
      <RandomizedLight amount={6} radius={2.5} ambient={0.45} intensity={Math.PI} position={[1.2, 8, 1.6]} bias={0.0008} mapSize={1024} size={9} near={1} far={30} />
    </AccumulativeShadows>
  );
}

/** Low tier: a baked radial blob texture (generated once on a 2D canvas) — one quad, no extra passes. */
function BlobShadow() {
  const texture = useMemo(() => {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      g.addColorStop(0, "rgba(40,30,22,0.55)");
      g.addColorStop(0.45, "rgba(40,30,22,0.25)");
      g.addColorStop(1, "rgba(40,30,22,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <planeGeometry args={[2.2, 2.2]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
