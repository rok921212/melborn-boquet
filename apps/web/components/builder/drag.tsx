"use client";

/**
 * Pointer-based drag from the DOM palette onto the active view (§6.5). dnd-kit isn't installed, and the
 * canvas isn't a DOM drop zone anyway, so this uses plain pointer events:
 *   pointerdown on a palette item → (after 6px of movement) drag starts, a ghost follows the pointer →
 *   each move asks the active view (3D raycast / 2D projection) for the nearest free slot accepting the
 *   flower → hoveredSlotId glows → pointerup places there, or cancels if no slot is highlighted.
 * Mouse can drag from anywhere on the item; touch drags from the grip handle (touch-action: none) so the
 * palette stays scrollable and a plain tap still selects for tap-to-place.
 */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { FlowerVariantDto } from "@bloom/shared";
import { describeFlower, flowerOf, slotsAccepting, useBuilder } from "@/stores/builderStore";
import { getView } from "@/lib/builder/viewBridge";
import { FlowerGlyph } from "./FlowerGlyph";

const DRAG_THRESHOLD = 6;
const pointer = { x: 0, y: 0 };

export function usePaletteDrag() {
  /** Set after a real drag so the click that may follow pointerup doesn't toggle selection. */
  const suppressClick = useRef(false);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, flower: FlowerVariantDto) => {
    if (!flower.inStock || e.button !== 0) return;
    const fromHandle = !!(e.target as HTMLElement).closest("[data-drag-handle]");
    if (e.pointerType !== "mouse" && !fromHandle) return;
    if (fromHandle) e.preventDefault();

    const id = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    suppressClick.current = false;

    const update = (x: number, y: number) => {
      pointer.x = x;
      pointer.y = y;
      const s = useBuilder.getState();
      const view = getView();
      const candidates = new Set(slotsAccepting(s, flower, true).map((slot) => slot.id));
      s.setHovered(view && view.contains(x, y) ? view.pickSlot(x, y, candidates) : null);
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        active = true;
        pointer.x = ev.clientX;
        pointer.y = ev.clientY;
        useBuilder.getState().setDragging(flower.id);
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        window.getSelection()?.removeAllRanges();
      }
      ev.preventDefault();
      update(ev.clientX, ev.clientY);
    };

    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      if (!active) return;
      suppressClick.current = true;
      const s = useBuilder.getState();
      const slotId = s.hoveredSlotId;
      s.setDragging(null);
      if (drop && slotId) s.place(slotId, flower.id);
      else useBuilder.setState({ announcement: `Drag cancelled — ${describeFlower(flower)} not placed.` });
    };
    const onUp = (ev: PointerEvent) => ev.pointerId === id && finish(true);
    const onCancel = (ev: PointerEvent) => ev.pointerId === id && finish(false);
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && finish(false);

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
  };

  /** Call at the top of the item's onClick; true means "this click ended a drag, ignore it". */
  const consumeClick = () => {
    const v = suppressClick.current;
    suppressClick.current = false;
    return v;
  };

  return { onPointerDown, consumeClick };
}

/** Floating preview under the pointer while dragging. */
export function DragGhost() {
  const flower = useBuilder((s) => flowerOf(s, s.draggingFlowerId));
  const hasTarget = useBuilder((s) => !!s.draggingFlowerId && !!s.hoveredSlotId);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!flower) return;
    const place = (x: number, y: number) => {
      if (ref.current) ref.current.style.transform = `translate(${x - 28}px, ${y - 28}px)`;
    };
    place(pointer.x, pointer.y);
    const onMove = (e: PointerEvent) => place(e.clientX, e.clientY);
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [flower]);

  if (!flower) return null;
  return (
    <div
      ref={ref}
      aria-hidden
      className={`pointer-events-none fixed left-0 top-0 z-50 flex size-14 items-center justify-center rounded-full border-2 bg-white/90 shadow-lg transition-colors ${
        hasTarget ? "border-amber-400" : "border-stone-300"
      }`}
    >
      <svg viewBox="-1 -1 2 2" className="size-11">
        <FlowerGlyph type={flower.flowerTypeName} color={flower.colourHex} r={0.9} />
      </svg>
    </div>
  );
}
