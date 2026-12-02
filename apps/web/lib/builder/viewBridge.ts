/**
 * The DOM palette (drag source) and the active view (3D canvas or 2D SVG) live in different React trees —
 * the R3F canvas has its own reconciler — so the active view registers a small imperative API here.
 */
export interface BuilderView {
  /** Slot under/near a viewport point, restricted to `candidates`. */
  pickSlot(clientX: number, clientY: number, candidates: ReadonlySet<string>): string | null;
  /** Is this viewport point over the view at all? */
  contains(clientX: number, clientY: number): boolean;
  /** Render the bouquet from a fixed angle and return a THUMB_SIZE² image data URL (webp, jpeg fallback). */
  capture(): Promise<string | null>;
}

let current: BuilderView | null = null;

export function registerView(view: BuilderView): () => void {
  current = view;
  return () => {
    if (current === view) current = null;
  };
}

export const getView = () => current;

/** Order thumbnail size (§8.7). The API accepts data URLs up to 1.5 MB; encodeThumbnail stays under that. */
export const THUMB_SIZE = 1024;
const MAX_DATA_URL = 1_400_000;
export const THUMB_BACKGROUND = "#f5f1ea";

/** Draw a source onto a square THUMB_SIZE canvas with the cream background and encode it (webp, jpeg fallback) under the upload limit. */
export function encodeThumbnail(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  size = THUMB_SIZE,
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = THUMB_BACKGROUND;
  ctx.fillRect(0, 0, size, size);
  draw(ctx, size);
  for (const q of [0.88, 0.8, 0.7, 0.55]) {
    const webp = canvas.toDataURL("image/webp", q);
    // Browsers without a webp encoder return png; use jpeg then (a 1024² png render is too big to upload).
    const url = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", q);
    if (url.length <= MAX_DATA_URL) return url;
  }
  return null;
}

/** Fit a w×h source into a square of `size`, centred (contain). */
export function containRect(w: number, h: number, size: number) {
  const s = Math.min(size / w, size / h);
  const dw = w * s;
  const dh = h * s;
  return { x: (size - dw) / 2, y: (size - dh) / 2, w: dw, h: dh };
}
