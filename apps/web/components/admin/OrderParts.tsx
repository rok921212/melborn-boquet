"use client";

import { formatAud, ORDER_STATUS_LABELS, type OrderDto, type OrderEventDto, type OrderItemDto, type OrderStatus } from "@bloom/shared";
import { formatDateTime, useApiData } from "./hooks";

/** Mirrors ALLOWED_TRANSITIONS in apps/api/src/services/orders.ts (the API is the source of truth). */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ["CANCELLED"],
  PAID: ["IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  IN_PREPARATION: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "IN_PREPARATION"],
  DELIVERED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export const ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  IN_PREPARATION: "Start preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Mark delivered",
  CANCELLED: "Cancel order",
};

/** Groups a slot→flower list into "3 × Rose (Red)" counts for the florist. */
export function stemCounts(slotList: { flower: string }[]): { flower: string; count: number }[] {
  const m = new Map<string, number>();
  for (const s of slotList) m.set(s.flower, (m.get(s.flower) ?? 0) + 1);
  return [...m.entries()].map(([flower, count]) => ({ flower, count })).sort((a, b) => b.count - a.count);
}

export function ItemThumb({ item, size = "h-20 w-20" }: { item: OrderItemDto; size?: string }) {
  if (!item.thumbnailUrl) return <div className={`${size} shrink-0 rounded-md bg-stone-100`} aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- builder thumbnails live on the API/CDN host
  return <img src={item.thumbnailUrl} alt={`Design preview for ${item.name}`} className={`${size} shrink-0 rounded-md border border-stone-200 object-cover`} />;
}

export function SlotListTable({ slotList }: { slotList: { slotId: string; flower: string }[] }) {
  return (
    <div className="mt-2 grid gap-3 sm:grid-cols-2">
      <table className="text-xs">
        <caption className="mb-1 text-left font-semibold text-stone-600">Stems</caption>
        <tbody>
          {stemCounts(slotList).map((s) => (
            <tr key={s.flower}>
              <td className="pr-2 tabular-nums font-semibold">{s.count} ×</td>
              <td>{s.flower}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="text-xs">
        <caption className="mb-1 text-left font-semibold text-stone-600">Slot → flower</caption>
        <tbody>
          {slotList.map((s) => (
            <tr key={s.slotId} className="border-b border-stone-100 last:border-0">
              <td className="pr-3 font-mono text-stone-500">{s.slotId}</td>
              <td>{s.flower}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OrderItems({ order, names = {} }: { order: OrderDto; names?: Record<string, string> }) {
  return (
    <ul className="divide-y divide-stone-100">
      {order.items.map((item) => (
        <li key={item.id} className="flex gap-3 py-3">
          <ItemThumb item={item} />
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-2">
              <p className="font-medium">
                {item.quantity} × {item.name}
                {item.type === "CUSTOM_DESIGN" ? <span className="ml-2 rounded bg-rose-50 px-1.5 text-xs text-rose-800">Custom design</span> : null}
              </p>
              <p className="tabular-nums text-stone-700">{formatAud(item.unitPriceCents * item.quantity)}</p>
            </div>
            {item.design ? (
              <p className="text-xs text-stone-500">
                Wrap: {names[item.design.wrapId] ?? item.design.wrapId} · Ribbon: {names[item.design.ribbonId] ?? item.design.ribbonId}
              </p>
            ) : null}
            {item.slotList && item.slotList.length > 0 ? <SlotListTable slotList={item.slotList} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function describeEvent(e: OrderEventDto): string {
  const d = (e.data ?? {}) as Record<string, unknown>;
  const status = (s: unknown) => (typeof s === "string" && s in ORDER_STATUS_LABELS ? ORDER_STATUS_LABELS[s as OrderStatus] : String(s));
  switch (e.type) {
    case "CREATED":
      return `Order created${typeof d.totalCents === "number" ? ` (${formatAud(d.totalCents)})` : ""}`;
    case "STATUS_CHANGED":
      return `Status: ${status(d.from)} → ${status(d.to)}${d.reason ? ` (${String(d.reason)})` : ""}`;
    case "REFUNDED":
      return `Refunded ${typeof d.amountCents === "number" ? formatAud(d.amountCents) : ""}${d.full ? " (full)" : ""}${d.source === "stripe" ? " via Stripe" : ""}`;
    case "NOTE":
      return `Note: ${String(d.note ?? "")}`;
    case "PAYMENT_FAILED":
      return `Payment failed${d.reason ? `: ${String(d.reason)}` : ""}`;
    case "NEEDS_ATTENTION":
      return `Flagged: ${String(d.reason ?? "needs attention")}`;
    default: {
      const extra = e.data ? ` ${JSON.stringify(e.data)}` : "";
      return `${e.type.replace(/_/g, " ").toLowerCase()}${extra}`;
    }
  }
}

export function EventsTimeline({ events }: { events: OrderEventDto[] }) {
  if (events.length === 0) return <p className="text-sm text-stone-500">No events.</p>;
  return (
    <ol className="relative space-y-3 border-l border-stone-200 pl-4">
      {[...events].reverse().map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-rose-600" aria-hidden />
          <p className="text-sm">{describeEvent(e)}</p>
          <p className="text-xs text-stone-500">{formatDateTime(e.createdAt)}</p>
        </li>
      ))}
    </ol>
  );
}

/** id → name map of wraps and ribbons, so custom designs show "Kraft paper" instead of an id. */
export function useWrapRibbonNames(): Record<string, string> {
  const wraps = useApiData<{ items: { id: string; name: string }[] }>("/admin/wraps");
  const ribbons = useApiData<{ items: { id: string; name: string }[] }>("/admin/ribbons");
  const out: Record<string, string> = {};
  for (const i of [...(wraps.data?.items ?? []), ...(ribbons.data?.items ?? [])]) out[i.id] = i.name;
  return out;
}
