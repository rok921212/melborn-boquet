"use client";

/**
 * High-tier post-processing (§8.5): N8AO ambient occlusion, a very subtle depth of field, tone mapping and
 * SMAA. Dynamic-imported (see loadPostFx) so the postprocessing/n8ao code only downloads on the high tier.
 *
 * The composer renders into float targets, so the renderer's own tone mapping is switched off while it is
 * mounted (@react-three/postprocessing does that) — the <ToneMapping> effect re-applies the same Neutral curve.
 */
import { DepthOfField, EffectComposer, N8AO, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode, type EffectComposer as EffectComposerImpl } from "postprocessing";
import { fxBridge } from "./fxBridge";

export default function PostFx() {
  // The composer is created asynchronously; a callback ref sees it (and null on unmount).
  const setComposer = (c: EffectComposerImpl | null) => {
    fxBridge.composer = c ?? null;
  };
  return (
    <EffectComposer ref={setComposer} multisampling={0} enableNormalPass={false}>
      {/* Scene units: the slot dome has radius 1 (≈ 18 cm), so 0.12 ≈ 2 cm — the spec's ~5 cm at real scale. */}
      <N8AO aoRadius={0.12} distanceFalloff={0.6} intensity={1.5} quality="medium" halfRes />
      <DepthOfField target={[0, -0.1, 0]} worldFocusRange={3.2} bokehScale={1.1} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <SMAA />
    </EffectComposer>
  );
}
