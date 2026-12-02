/**
 * Tiny shared handles between the scene and the thumbnail capture: the mounted post-FX composer (if any) and
 * the lazily loaded post-FX module.
 */
import type { EffectComposer } from "postprocessing";

export const fxBridge: { composer: EffectComposer | null } = { composer: null };

let postFxModule: Promise<typeof import("./PostFx")> | null = null;

/** Dynamic import of the post-FX chunk (high tier only). */
export function loadPostFx() {
  postFxModule ??= import("./PostFx");
  return postFxModule;
}
