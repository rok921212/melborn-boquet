"use client";

/**
 * 2D fallback builder (§6.6): same store and Design JSON as the 3D view, drawn as a top-down SVG.
 * Slots are projected from their (x, z) position; tap-to-place, drag-and-drop and keyboard all work.
 */
import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { activeFlowerOf, slotsAccepting, tapCandidates, templateOf, useBuilder } from "@/stores/builderStore";
import { nearestSlot2D, project2D, RING_RADIUS_2D } from "@/lib/builder/geometry";
import { encodeThumbnail, registerView, THUMB_SIZE } from "@/lib/builder/viewBridge";
import { FlowerGlyph } from "./FlowerGlyph";
import { useSlotKeyboard } from "./useSlotKeyboard";

const VIEW = 1.35;

/** Scalloped paper edge around the bouquet. */
function wrapPath(points = 18, outer = 1.28, inner = 1.16) {
  const d: string[] = [];
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? outer : inner;
    d.push(`${i === 0 ? "M" : "L"}${(Math.cos(a) * rr).toFixed(3)},${(Math.sin(a) * rr).toFixed(3)}`);
  }
  return `${d.join(" ")} Z`;
}
const WRAP_PATH = wrapPath();

export default function Builder2D({ label }: { label: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const onKeyDown = useSlotKeyboard();
  const { template, placements, flowers, wrap, ribbon, validFree, hovered, selected, tapIds } = useBuilder(
    useShallow((s) => {
      const flower = activeFlowerOf(s);
      return {
        template: templateOf(s),
        placements: s.design.placements,
        flowers: s.catalogue?.flowers,
        wrap: s.catalogue?.wraps.find((w) => w.id === s.design.wrapId),
        ribbon: s.catalogue?.ribbons.find((r) => r.id === s.design.ribbonId),
        validFree: flower ? slotsAccepting(s, flower, true).map((x) => x.id).join(",") : "",
        hovered: s.hoveredSlotId,
        selected: s.selectedSlotId,
        tapIds: [...tapCandidates(s)].join(","),
      };
    }),
  );

  const ready = !!template && !!flowers;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const toLocal = (x: number, y: number): [number, number] | null => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const p = new DOMPoint(x, y).matrixTransform(ctm.inverse());
      return [p.x, p.y];
    };
    const contains = (x: number, y: number) => {
      const r = svg.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    return registerView({
      contains,
      pickSlot: (x, y, candidates) => {
        const p = contains(x, y) ? toLocal(x, y) : null;
        const slots = templateOf(useBuilder.getState())?.slots ?? [];
        return p ? (nearestSlot2D(slots, p, { candidates, maxDistance: 0.32 })?.id ?? null) : null;
      },
      capture: async () => {
        const clone = svg.cloneNode(true) as SVGSVGElement;
        clone.querySelectorAll("[data-marker]").forEach((n) => n.remove());
        clone.setAttribute("width", String(THUMB_SIZE));
        clone.setAttribute("height", String(THUMB_SIZE));
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        const xml = new XMLSerializer().serializeToString(clone);
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
        await img.decode();
        return encodeThumbnail((ctx, size) => ctx.drawImage(img, 0, 0, size, size));
      },
    });
  }, [ready]);

  if (!template || !flowers) return null;
  const valid = new Set(validFree ? validFree.split(",") : []);
  const byFlower = new Map(flowers.map((f) => [f.id, f]));
  const bySlot = new Map(placements.map((p) => [p.slotId, p]));
  const candidates = new Set(tapIds ? tapIds.split(",") : []);

  const onSlotClick = (id: string) => {
    if (useBuilder.getState().draggingFlowerId) return;
    useBuilder.getState().activateSlot(id);
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
      className="h-full w-full touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
      role="application"
      aria-label={label}
      aria-roledescription="bouquet, top-down view"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible") && useBuilder.getState().hoveredSlotId === null) useBuilder.getState().moveCursor(1);
      }}
      onPointerLeave={() => {
        if (!useBuilder.getState().draggingFlowerId) useBuilder.getState().setHovered(null);
      }}
    >
      <path d={WRAP_PATH} fill={wrap?.colourHex ?? "#c8a27a"} stroke="rgba(0,0,0,0.15)" strokeWidth={0.01} />
      <circle r={1.06} fill="#4a6a44" />
      {/* Ribbon bow at the front. */}
      <g transform="translate(0 1.22)" fill={ribbon?.colourHex ?? "#f8f1e0"} stroke="rgba(0,0,0,0.2)" strokeWidth={0.008}>
        <ellipse cx={-0.1} rx={0.1} ry={0.055} />
        <ellipse cx={0.1} rx={0.1} ry={0.055} />
        <circle r={0.04} />
      </g>

      {template.slots.map((slot) => {
        const [x, y] = project2D(slot);
        const r = RING_RADIUS_2D[slot.ring];
        const placement = bySlot.get(slot.id);
        const flower = placement ? byFlower.get(placement.flowerVariantId) : undefined;
        const isValid = valid.has(slot.id);
        const isHover = hovered === slot.id;
        const isSelected = selected === slot.id;
        const clickable = candidates.has(slot.id);
        return (
          <g
            key={slot.id}
            transform={`translate(${x} ${y})`}
            onClick={() => onSlotClick(slot.id)}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse" && clickable && !useBuilder.getState().draggingFlowerId)
                useBuilder.getState().setHovered(slot.id);
            }}
            style={{ cursor: clickable ? "pointer" : "default" }}
            data-slot-id={slot.id}
          >
            {flower ? (
              <FlowerGlyph type={flower.flowerTypeName} color={flower.colourHex} r={r} twist={placement?.twist} />
            ) : (
              <circle r={r * 0.8} fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.25)" strokeWidth={0.008} strokeDasharray="0.03 0.03" />
            )}
            {isValid && !isHover && (
              <circle data-marker r={r * 0.9} fill="rgba(244,63,94,0.18)" stroke="#f43f5e" strokeWidth={0.02} />
            )}
            {isHover && (
              <circle data-marker r={r * 1.02} fill={isValid ? "rgba(250,204,21,0.3)" : "none"} stroke="#facc15" strokeWidth={0.03} />
            )}
            {isSelected && <circle data-marker r={r * 1.08} fill="none" stroke="#ffffff" strokeWidth={0.03} />}
          </g>
        );
      })}
    </svg>
  );
}
