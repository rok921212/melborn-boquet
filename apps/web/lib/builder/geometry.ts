/**
 * Pure geometry helpers for the bouquet builder (no three.js, no DOM) so they can be unit tested.
 * Slots live in "bouquet space": a unit dome centred on the origin, +Y up. The 3D scene renders the
 * bouquet group untransformed, so bouquet space == world space.
 */
import type { Slot } from "@bloom/shared";

export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];
export type Quat = [number, number, number, number];

export const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export function normalize(a: Vec3): [number, number, number] {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** Perpendicular distance from `point` to the ray (origin, dir) and the ray parameter of the closest point. */
export function distanceToRay(point: Vec3, origin: Vec3, dir: Vec3): { distance: number; t: number } {
  const d = normalize(dir);
  const v = sub(point, origin);
  const t = dot(v, d);
  if (t < 0) return { distance: length(v), t };
  const closest: Vec3 = [origin[0] + d[0] * t, origin[1] + d[1] * t, origin[2] + d[2] * t];
  return { distance: length(sub(point, closest)), t };
}

export interface NearestOptions {
  /** Only consider these slot ids (e.g. free slots that accept the dragged size class). */
  candidates?: ReadonlySet<string>;
  /** Max perpendicular distance from the ray, in bouquet units. */
  maxDistance?: number;
  /** Skip slots whose normal points away from the viewer (back of the dome). */
  cullBackFacing?: boolean;
}

/**
 * Nearest slot to a picking ray. Used for forgiving drag-and-drop snapping: the pointer does not need to be
 * exactly over a slot, the closest valid one within `maxDistance` wins. Ties (within 2 cm) prefer the slot
 * closest to the camera so we never snap to something hidden behind the dome.
 */
export function nearestSlotToRay(slots: readonly Slot[], origin: Vec3, dir: Vec3, opts: NearestOptions = {}): Slot | null {
  const { candidates, maxDistance = 0.4, cullBackFacing = true } = opts;
  const d = normalize(dir);
  let best: { slot: Slot; distance: number; t: number } | null = null;
  for (const slot of slots) {
    if (candidates && !candidates.has(slot.id)) continue;
    if (cullBackFacing && dot(slot.normal, d) > 0.35) continue;
    const { distance, t } = distanceToRay(slot.position, origin, d);
    if (t < 0 || distance > maxDistance) continue;
    if (!best || distance < best.distance - 0.02 || (Math.abs(distance - best.distance) <= 0.02 && t < best.t)) {
      best = { slot, distance, t };
    }
  }
  return best?.slot ?? null;
}

/** Top-down projection used by the 2D builder: bouquet (x, z) → SVG (x, y). */
export const project2D = (slot: Pick<Slot, "position">): Vec2 => [slot.position[0], slot.position[2]];

export const RING_RADIUS_2D: Record<Slot["ring"], number> = { CENTER: 0.21, INNER: 0.19, OUTER: 0.15 };

/** Nearest slot to a 2D point (top-down) within `maxDistance`. */
export function nearestSlot2D(
  slots: readonly Slot[],
  point: Vec2,
  opts: { candidates?: ReadonlySet<string>; maxDistance?: number } = {},
): Slot | null {
  const { candidates, maxDistance = 0.3 } = opts;
  let best: Slot | null = null;
  let bestD = Infinity;
  for (const slot of slots) {
    if (candidates && !candidates.has(slot.id)) continue;
    const [x, y] = project2D(slot);
    const dd = Math.hypot(x - point[0], y - point[1]);
    if (dd <= maxDistance && dd < bestD) {
      best = slot;
      bestD = dd;
    }
  }
  return best;
}

const RING_ORDER: Record<Slot["ring"], number> = { CENTER: 0, INNER: 1, OUTER: 2 };

/** Stable reading order for keyboard navigation: centre → inner ring → outer ring, clockwise from the front. */
export function orderSlots<T extends Pick<Slot, "ring" | "position">>(slots: readonly T[]): T[] {
  const az = (s: T) => {
    const a = Math.atan2(s.position[0], s.position[2]); // 0 = facing the camera (+Z)
    return a < 0 ? a + Math.PI * 2 : a;
  };
  return [...slots].sort((a, b) => RING_ORDER[a.ring] - RING_ORDER[b.ring] || az(a) - az(b));
}

/** Next id in `ordered` after `current`, wrapping; `delta` = +1 / -1. Starts at the first item when `current` is unknown. */
export function cycle(ordered: readonly string[], current: string | null, delta: number): string | null {
  if (ordered.length === 0) return null;
  const i = current ? ordered.indexOf(current) : -1;
  if (i === -1) return delta >= 0 ? ordered[0] : ordered[ordered.length - 1];
  return ordered[(i + delta + ordered.length) % ordered.length];
}

/** Quaternion rotating +Y onto `normal`, then spinning `twistDeg` around the (new) local Y axis. */
export function orientationQuat(normal: Vec3, twistDeg = 0): Quat {
  const n = normalize(normal);
  // Shortest arc from (0,1,0) to n: axis = Y × n = (n.z, 0, -n.x), cos = n.y.
  let q: Quat;
  if (n[1] < -0.999999) q = [1, 0, 0, 0];
  else {
    const w = 1 + n[1];
    const x = n[2];
    const z = -n[0];
    const l = Math.hypot(x, w, z);
    q = [x / l, 0, z / l, w / l];
  }
  const half = ((twistDeg * Math.PI) / 180) / 2;
  const t: Quat = [0, Math.sin(half), 0, Math.cos(half)];
  return multiplyQuat(q, t);
}

export function multiplyQuat(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Human message for the stem-count rule. */
export function stemMessage(count: number, min: number, max: number): { ok: boolean; message: string } {
  if (count < min) {
    const n = min - count;
    return { ok: false, message: `Add ${n} more stem${n === 1 ? "" : "s"} (minimum ${min}).` };
  }
  if (count > max) return { ok: false, message: `Too many stems — the maximum is ${max}.` };
  if (count === max) return { ok: true, message: `Full bouquet — ${max} of ${max} slots used.` };
  return { ok: true, message: `${count} of ${max} slots used.` };
}
