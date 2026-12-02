"use client";

import { formatAud } from "@bloom/shared";
import { useState } from "react";

/** Hand-rolled SVG bar chart of revenue per day (no chart library installed). */
export function RevenueChart({ data }: { data: { date: string; totalCents: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (data.length === 0) return <p className="text-sm text-stone-500">No revenue yet.</p>;
  const W = 600;
  const H = 160;
  const padB = 20;
  const max = Math.max(1, ...data.map((d) => d.totalCents));
  const slot = W / data.length;
  const barW = Math.max(2, slot * 0.7);
  const active = hover !== null ? data[hover] : null;
  const short = (d: string) => {
    const [, m, day] = d.split("-");
    return `${Number(day)}/${Number(m)}`;
  };

  return (
    <figure>
      <div className="mb-1 h-5 text-xs text-stone-600" aria-live="polite">
        {active ? `${short(active.date)}: ${formatAud(active.totalCents)}` : `Peak day ${formatAud(max === 1 ? 0 : max)}`}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" role="img" aria-label="Revenue per day">
        <line x1={0} x2={W} y1={H - padB} y2={H - padB} stroke="#d6d3d1" strokeWidth={1} />
        {data.map((d, i) => {
          const h = ((H - padB - 8) * d.totalCents) / max;
          const x = i * slot + (slot - barW) / 2;
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * slot} y={0} width={slot} height={H - padB} fill="transparent" />
              <rect x={x} y={H - padB - h} width={barW} height={Math.max(h, d.totalCents > 0 ? 1 : 0)} rx={2} fill={hover === i ? "#9f1239" : "#e11d48"} opacity={hover === null || hover === i ? 1 : 0.55}>
                <title>{`${d.date}: ${formatAud(d.totalCents)}`}</title>
              </rect>
              {(i === 0 || i === data.length - 1 || (data.length > 10 && i % 7 === 0)) && (
                <text x={i * slot + slot / 2} y={H - 5} textAnchor="middle" fontSize={10} fill="#78716c">
                  {short(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Horizontal bars of booked orders vs capacity per delivery slot. */
export function SlotLoadBars({ rows }: { rows: { slotId: string; label: string; count: number; capacity: number }[] }) {
  if (rows.length === 0) return <p className="text-sm text-stone-500">No delivery slots on this day.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const pct = r.capacity > 0 ? Math.min(100, Math.round((r.count / r.capacity) * 100)) : 0;
        const colour = pct >= 100 ? "bg-red-600" : pct >= 75 ? "bg-amber-500" : "bg-emerald-600";
        return (
          <li key={r.slotId}>
            <div className="flex justify-between text-xs text-stone-700">
              <span>{r.label}</span>
              <span>
                {r.count} / {r.capacity}
              </span>
            </div>
            <div className="mt-0.5 h-2.5 overflow-hidden rounded-full bg-stone-100" role="meter" aria-valuemin={0} aria-valuemax={r.capacity} aria-valuenow={r.count} aria-label={`${r.label} load`}>
              <div className={`h-full ${colour}`} style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
