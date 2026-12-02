"use client";

/**
 * Accessible slot list: every slot as a button (roving tabindex), mirroring the 3D/2D cursor. Arrow keys move
 * between slots, Enter places the selected flower / selects the placed one, Delete removes.
 */
import { useMemo, useRef, type KeyboardEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { activeFlowerOf, describeFlower, slotsAccepting, templateOf, useBuilder } from "@/stores/builderStore";
import { orderSlots } from "@/lib/builder/geometry";

const RING_LABEL = { CENTER: "centre", INNER: "inner ring", OUTER: "outer ring" } as const;

export function SlotList() {
  const { template, placements, flowers, hovered, selected, accepting } = useBuilder(
    useShallow((s) => {
      const f = activeFlowerOf(s);
      return {
        template: templateOf(s),
        placements: s.design.placements,
        flowers: s.catalogue?.flowers,
        hovered: s.hoveredSlotId,
        selected: s.selectedSlotId,
        accepting: f ? slotsAccepting(s, f, false).map((x) => x.id).join(",") : null,
      };
    }),
  );
  const listRef = useRef<HTMLUListElement>(null);
  const ordered = useMemo(() => (template ? orderSlots(template.slots) : []), [template]);
  if (!template || !flowers) return null;

  const accepts = accepting === null ? null : new Set(accepting ? accepting.split(",") : []);
  const bySlot = new Map(placements.map((p) => [p.slotId, p]));
  const byFlower = new Map(flowers.map((f) => [f.id, f]));
  const focusId = hovered && ordered.some((s) => s.id === hovered) ? hovered : ordered[0]?.id;

  const focusSlot = (id: string) => listRef.current?.querySelector<HTMLButtonElement>(`[data-slot="${id}"]`)?.focus();

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const s = useBuilder.getState();
    // When a flower is selected, arrows skip slots that can't take it.
    const nav = accepts ? ordered.filter((x) => accepts.has(x.id)) : ordered;
    const pos = nav.findIndex((x) => x.id === ordered[index].id);
    const step = (d: number) => {
      if (!nav.length) return;
      const next = nav[(pos === -1 ? (d > 0 ? 0 : nav.length - 1) : (pos + d + nav.length) % nav.length)];
      focusSlot(next.id);
    };
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        step(1);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        step(-1);
        break;
      case "Delete":
      case "Backspace":
        s.remove(ordered[index].id);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <details className="rounded-2xl border border-stone-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer select-none font-medium text-stone-800">
        Slot list <span className="font-normal text-stone-500">({placements.length} filled · keyboard &amp; screen-reader friendly)</span>
      </summary>
      <ul ref={listRef} className="mt-3 flex flex-wrap gap-1.5" aria-label="Bouquet slots">
        {ordered.map((slot, i) => {
          const p = bySlot.get(slot.id);
          const flower = p ? byFlower.get(p.flowerVariantId) : undefined;
          const ok = accepts ? accepts.has(slot.id) : true;
          const label = `Slot ${slot.id}, ${RING_LABEL[slot.ring]}: ${flower ? describeFlower(flower) : "empty"}${
            accepts && !ok ? " (doesn't fit the selected flower)" : ""
          }`;
          return (
            <li key={slot.id}>
              <button
                type="button"
                data-slot={slot.id}
                tabIndex={slot.id === focusId ? 0 : -1}
                aria-label={label}
                aria-disabled={!ok || undefined}
                aria-pressed={selected === slot.id}
                onFocus={() => useBuilder.getState().setHovered(slot.id)}
                onBlur={() => useBuilder.getState().setHovered(null)}
                onClick={() => useBuilder.getState().activateSlot(slot.id)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-xs transition ${
                  hovered === slot.id ? "border-amber-400 ring-2 ring-amber-200" : "border-stone-200"
                } ${selected === slot.id ? "bg-stone-900 text-white" : ""} ${!ok ? "opacity-40" : ""} ${
                  accepts && ok && !p ? "border-rose-400 bg-rose-50" : ""
                }`}
              >
                <span
                  aria-hidden
                  className="size-2.5 rounded-full border border-black/10"
                  style={{ background: flower?.colourHex ?? "transparent" }}
                />
                {slot.id}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
