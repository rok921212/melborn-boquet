"use client";

import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { formatAud, type FlowerVariantDto, type SizeClass } from "@bloom/shared";
import { describeFlower, useBuilder } from "@/stores/builderStore";
import { FlowerGlyph } from "./FlowerGlyph";
import { usePaletteDrag } from "./drag";

const GROUPS: { sizeClass: SizeClass; label: string; hint: string }[] = [
  { sizeClass: "FOCAL", label: "Focal flowers", hint: "Centre & inner ring" },
  { sizeClass: "MEDIUM", label: "Medium flowers", hint: "Inner ring" },
  { sizeClass: "SMALL", label: "Small flowers", hint: "Outer ring" },
  { sizeClass: "FILLER", label: "Fillers", hint: "Outer ring" },
  { sizeClass: "GREENERY", label: "Greenery", hint: "Outer ring" },
];

export function Palette({ flowers }: { flowers: FlowerVariantDto[] }) {
  const { selectedFlowerId, counts } = useBuilder(
    useShallow((s) => ({
      selectedFlowerId: s.selectedFlowerId,
      counts: s.design.placements.map((p) => p.flowerVariantId).join(","),
    })),
  );
  const countOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const id of counts ? counts.split(",") : []) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [counts]);
  const { onPointerDown, consumeClick } = usePaletteDrag();

  return (
    <div className="space-y-4">
      <p className="text-xs text-stone-500">
        Drag a flower onto the bouquet, or tap it and then tap a glowing slot. Keyboard: select with Enter, then use the arrow
        keys on the bouquet and Enter to place.
      </p>
      {GROUPS.map((g) => {
        const items = flowers.filter((f) => f.sizeClass === g.sizeClass);
        if (items.length === 0) return null;
        return (
          <div key={g.sizeClass} role="group" aria-labelledby={`pal-${g.sizeClass}`}>
            <h4 id={`pal-${g.sizeClass}`} className="mb-1.5 flex items-baseline justify-between text-xs font-semibold uppercase tracking-wide text-stone-600">
              {g.label}
              <span className="font-normal normal-case tracking-normal text-stone-400">{g.hint}</span>
            </h4>
            <ul className="grid grid-cols-2 gap-2">
              {items.map((f) => {
                const selected = selectedFlowerId === f.id;
                const count = countOf.get(f.id) ?? 0;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      disabled={!f.inStock}
                      aria-pressed={selected}
                      aria-label={`${describeFlower(f)}, ${formatAud(f.priceCents)} per stem${f.inStock ? "" : ", out of stock"}${count ? `, ${count} in bouquet` : ""}`}
                      onPointerDown={(e) => onPointerDown(e, f)}
                      onClick={() => {
                        if (consumeClick()) return;
                        const s = useBuilder.getState();
                        s.selectFlower(selected ? null : f.id);
                      }}
                      className={`group relative flex w-full items-center gap-2 rounded-xl border p-2 text-left text-sm transition select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 ${
                        selected
                          ? "border-rose-500 bg-rose-50 ring-2 ring-rose-200"
                          : "border-stone-200 bg-white hover:border-stone-400"
                      } disabled:cursor-not-allowed disabled:opacity-45 disabled:grayscale ${f.inStock ? "cursor-grab active:cursor-grabbing" : ""}`}
                    >
                      <svg viewBox="-1 -1 2 2" className="size-9 shrink-0 rounded-full bg-emerald-900/80" aria-hidden>
                        <FlowerGlyph type={f.flowerTypeName} color={f.colourHex} r={0.85} />
                      </svg>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {f.colourName} {f.flowerTypeName.toLowerCase()}
                        </span>
                        <span className="block text-xs text-stone-500">
                          {f.inStock ? `${formatAud(f.priceCents)} / stem` : "Out of stock"}
                        </span>
                      </span>
                      {count > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white">
                          {count}
                        </span>
                      )}
                      {f.inStock && (
                        <span
                          data-drag-handle
                          aria-hidden
                          title="Drag onto the bouquet"
                          className="touch-none rounded-md px-1 py-2 text-stone-400 group-hover:text-stone-600"
                        >
                          <svg viewBox="0 0 6 10" className="h-4 w-2.5 fill-current">
                            {[0, 1, 2].map((r) =>
                              [0, 1].map((c) => <circle key={`${r}${c}`} cx={1 + c * 4} cy={1 + r * 4} r={1} />),
                            )}
                          </svg>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
