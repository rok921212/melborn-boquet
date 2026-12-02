"use client";

import type { Slot } from "@bloom/shared";

const RING_COLOUR: Record<Slot["ring"], string> = { CENTER: "#be123c", INNER: "#f59e0b", OUTER: "#059669" };

/** Top-down (x/z) view of template slot positions; dot size hints at the largest accepted flower. */
export function TemplatePreview({ slots }: { slots: Slot[] }) {
  if (slots.length === 0) return <p className="text-xs text-stone-500">No slots to preview.</p>;
  const extent = Math.max(0.05, ...slots.map((s) => Math.max(Math.abs(s.position[0]), Math.abs(s.position[2]))));
  const S = 220;
  const pad = 18;
  const scale = (S / 2 - pad) / extent;
  const radius = (s: Slot) => (s.accepts.includes("FOCAL") ? 9 : s.accepts.includes("MEDIUM") ? 7 : s.accepts.includes("SMALL") ? 5.5 : 4.5);
  const ys = slots.map((s) => s.position[1]);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return (
    <figure className="inline-block">
      <svg viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} className="h-56 w-56 rounded-md border border-stone-200 bg-stone-50" role="img" aria-label={`Top-down preview of ${slots.length} slots`}>
        <circle r={S / 2 - pad / 2} fill="none" stroke="#e7e5e4" strokeDasharray="3 3" />
        <line x1={-S / 2} x2={S / 2} y1={0} y2={0} stroke="#e7e5e4" />
        <line y1={-S / 2} y2={S / 2} x1={0} x2={0} stroke="#e7e5e4" />
        {[...slots]
          .sort((a, b) => a.position[1] - b.position[1])
          .map((s) => {
            const x = s.position[0] * scale;
            const y = s.position[2] * scale;
            // Normal projected on the x/z plane shows which way the stem leans.
            const nx = s.normal[0] * 14;
            const ny = s.normal[2] * 14;
            const heightT = maxY > minY ? (s.position[1] - minY) / (maxY - minY) : 1;
            return (
              <g key={s.id}>
                <line x1={x} y1={y} x2={x + nx} y2={y + ny} stroke="#a8a29e" strokeWidth={1} />
                <circle cx={x} cy={y} r={radius(s)} fill={RING_COLOUR[s.ring]} fillOpacity={0.45 + 0.5 * heightT} stroke="#fff" strokeWidth={1}>
                  <title>{`${s.id} · ${s.ring} · ${s.accepts.join("/")} · y=${s.position[1]}`}</title>
                </circle>
              </g>
            );
          })}
      </svg>
      <figcaption className="mt-1 flex gap-3 text-xs text-stone-600">
        {(Object.keys(RING_COLOUR) as Slot["ring"][]).map((r) => (
          <span key={r} className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: RING_COLOUR[r] }} />
            {r.toLowerCase()} ({slots.filter((s) => s.ring === r).length})
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
