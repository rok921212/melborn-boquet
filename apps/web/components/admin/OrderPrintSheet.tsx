"use client";

import type { OrderDto } from "@bloom/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { formatDate, useApiData } from "./hooks";
import { ItemThumb, stemCounts, useWrapRibbonNames } from "./OrderParts";
import { PrintStyles } from "./PrintStyles";
import { Btn, ErrorBox, Loading } from "./ui";

/** One-page order sheet for the florist's bench: big order #, delivery, card message, stems. */
export function OrderPrintSheet() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading } = useApiData<{ order: OrderDto }>(`/admin/orders/${id}`);
  const names = useWrapRibbonNames();

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const o = data.order;

  return (
    <article className="mx-auto max-w-3xl bg-white p-6 text-stone-900 print:max-w-none print:p-0">
      <PrintStyles />
      <div className="print-hide mb-4 flex gap-2">
        <Btn variant="primary" onClick={() => window.print()}>
          Print
        </Btn>
        <Link href={`/admin/orders/${o.id}`} className="rounded-md px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100">
          Back to order
        </Link>
      </div>

      <header className="flex items-start justify-between border-b-4 border-stone-900 pb-3">
        <div>
          <p className="text-sm uppercase tracking-widest text-stone-500">Order</p>
          <h1 className="text-6xl font-black leading-none">#{o.orderNumber}</h1>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold">{formatDate(o.deliveryDate)}</p>
          <p className="text-xl">{o.deliverySlot.label}</p>
        </div>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-6">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Deliver to</h2>
          <p className="text-xl font-semibold">{o.recipientName}</p>
          <p>{o.addressLine1}</p>
          {o.addressLine2 ? <p>{o.addressLine2}</p> : null}
          <p>
            {o.suburb} VIC {o.postcode}
          </p>
          <p>{o.recipientPhone}</p>
          {o.deliveryNotes ? <p className="mt-1 text-sm">Notes: {o.deliveryNotes}</p> : null}
        </div>
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Card message</h2>
          <p className="mt-1 min-h-20 whitespace-pre-wrap rounded border-2 border-dashed border-stone-400 p-3 text-lg italic">{o.cardMessage || "(no card)"}</p>
          <p className="mt-2 text-sm text-stone-600">From: {o.buyerName}</p>
        </div>
      </section>

      <section className="mt-6">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Items</h2>
        {o.items.map((item) => (
          <div key={item.id} className="print-avoid-break mt-3 flex gap-4 border-t border-stone-200 pt-3">
            {item.type === "CUSTOM_DESIGN" ? <ItemThumb item={item} size="h-48 w-48" /> : null}
            <div className="flex-1">
              <p className="text-lg font-semibold">
                {item.quantity} × {item.name}
              </p>
              {item.design ? (
                <p className="text-sm">
                  Wrap: {names[item.design.wrapId] ?? item.design.wrapId} · Ribbon: {names[item.design.ribbonId] ?? item.design.ribbonId}
                </p>
              ) : null}
              {item.slotList && item.slotList.length > 0 ? (
                <div className="mt-2 grid grid-cols-2 gap-4 text-sm">
                  <table>
                    <caption className="text-left text-xs font-semibold uppercase text-stone-500">Stems</caption>
                    <tbody>
                      {stemCounts(item.slotList).map((s) => (
                        <tr key={s.flower}>
                          <td className="w-6 pr-1 text-center">☐</td>
                          <td className="pr-2 font-bold tabular-nums">{s.count} ×</td>
                          <td>{s.flower}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <table className="text-xs">
                    <caption className="text-left text-xs font-semibold uppercase text-stone-500">Slot list</caption>
                    <tbody>
                      {item.slotList.map((s) => (
                        <tr key={s.slotId}>
                          <td className="pr-2 font-mono">{s.slotId}</td>
                          <td>{s.flower}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </section>
    </article>
  );
}
