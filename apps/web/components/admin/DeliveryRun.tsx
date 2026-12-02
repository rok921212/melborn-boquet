"use client";

import type { DeliveryPinDto, OrderDto } from "@bloom/shared";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { formatDate, melbourneToday, useApiData } from "./hooks";
import { PrintStyles } from "./PrintStyles";
import { SLOT_COLOURS } from "@/components/map/mapStyle";
import { LazyDeliveryRunMap } from "./map/lazy";
import { Btn, ErrorBox, inputCls, labelCls, Loading, PageHeader, StatusBadge } from "./ui";

interface RunDto {
  date: string;
  slots: { slot: { id: string; label: string }; zones: { zoneName: string; orders: OrderDto[] }[] }[];
}

export function DeliveryRun() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const date = params.get("date") || melbourneToday();
  const { data, error, loading } = useApiData<RunDto>(`/admin/delivery-run?date=${date}`);
  const pinsRes = useApiData<{ date: string; pins: DeliveryPinDto[] }>(`/admin/delivery-run/map?date=${date}`);
  const [slotFilter, setSlotFilter] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [showMap, setShowMap] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  const slotIds = data?.slots.map((s) => s.slot.id) ?? [];
  const colourFor = (slotId: string) => SLOT_COLOURS[Math.max(0, slotIds.indexOf(slotId)) % SLOT_COLOURS.length]!;
  const zoneNames = [...new Set(data?.slots.flatMap((s) => s.zones.filter((z) => z.orders.length).map((z) => z.zoneName)) ?? [])].sort();

  // Filters apply to both the map and the printable list.
  const slots = (data?.slots ?? [])
    .filter((s) => !slotFilter || s.slot.id === slotFilter)
    .map((s) => ({ ...s, zones: s.zones.filter((z) => !zoneFilter || z.zoneName === zoneFilter) }));
  const pins = (pinsRes.data?.date === date ? pinsRes.data.pins : []).filter(
    (p) => (!slotFilter || p.slotId === slotFilter) && (!zoneFilter || p.zoneName === zoneFilter),
  );
  const count = slots.reduce((n, s) => n + s.zones.reduce((m, z) => m + z.orders.length, 0), 0);
  const withoutPin = count - pins.length;

  return (
    <div>
      <PrintStyles />
      <PageHeader title="Delivery run">
        <div>
          <label htmlFor="run-date" className={`${labelCls} sr-only`}>
            Date
          </label>
          <input id="run-date" type="date" className={inputCls} value={date} onChange={(e) => router.replace(`${pathname}?date=${e.target.value}`)} />
        </div>
        <Btn onClick={() => router.replace(`${pathname}?date=${melbourneToday()}`)}>Today</Btn>
        <Btn onClick={() => router.replace(`${pathname}?date=${melbourneToday(1)}`)}>Tomorrow</Btn>
        <Btn variant="primary" onClick={() => window.print()}>
          Print
        </Btn>
      </PageHeader>

      <h2 className="mb-4 text-xl font-semibold">
        {formatDate(date)} · {count} deliver{count === 1 ? "y" : "ies"}
      </h2>
      <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <label htmlFor="run-slot" className={labelCls}>
            Slot
          </label>
          <select id="run-slot" className={inputCls} value={slotFilter} onChange={(e) => setSlotFilter(e.target.value)}>
            <option value="">All slots</option>
            {data?.slots.map((s) => (
              <option key={s.slot.id} value={s.slot.id}>
                {s.slot.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="run-zone" className={labelCls}>
            Zone
          </label>
          <select id="run-zone" className={inputCls} value={zoneFilter} onChange={(e) => setZoneFilter(e.target.value)}>
            <option value="">All zones</option>
            {zoneNames.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-rose-700" checked={showMap} onChange={(e) => setShowMap(e.target.checked)} />
          Show map
        </label>
        <ul className="flex flex-wrap gap-3 text-xs" aria-label="Slot colours">
          {data?.slots.map((s) => (
            <li key={s.slot.id} className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: colourFor(s.slot.id) }} aria-hidden="true" />
              {s.slot.label}
            </li>
          ))}
        </ul>
      </div>

      {showMap && pins.length > 0 ? (
        <div className="mb-6 grid gap-4 print:hidden lg:grid-cols-[1fr_18rem]" data-testid="delivery-run-map">
          <LazyDeliveryRunMap pins={pins} colourFor={colourFor} selected={selected} onSelect={setSelected} />
          <ol className="max-h-[460px] space-y-1 overflow-auto text-sm" aria-label="Pins on the map">
            {pins.map((p) => (
              <li key={p.orderId}>
                <button
                  type="button"
                  onClick={() => setSelected(p.orderId)}
                  aria-pressed={selected === p.orderId}
                  className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-stone-100 ${selected === p.orderId ? "bg-rose-50" : ""}`}
                >
                  <span
                    className="mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                    style={{ background: colourFor(p.slotId) }}
                  >
                    {p.orderNumber}
                  </span>
                  <span>
                    <span className="font-medium">{p.recipientName}</span>
                    <br />
                    <span className="text-xs text-stone-600">
                      {p.addressLine1}, {p.suburb}
                      {p.pinAdjusted ? " · pin adjusted" : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {withoutPin > 0 ? (
              <li className="px-2 py-1 text-xs text-stone-500">
                {withoutPin} order{withoutPin === 1 ? "" : "s"} without a pin (typed address only)
              </li>
            ) : null}
          </ol>
        </div>
      ) : null}
      <ErrorBox error={error} />
      {pinsRes.error ? <p className="mb-2 text-xs text-stone-500 print:hidden">Map pins unavailable: {pinsRes.error}</p> : null}
      {loading && !data ? <Loading /> : null}
      {data && count === 0 ? <p className="text-sm text-stone-500">No paid deliveries for this day.</p> : null}

      {slots
        .filter((s) => s.zones.some((z) => z.orders.length > 0))
        .map((s) => (
          <section key={s.slot.id} className="print-avoid-break mb-6">
            <h3 className="border-b-2 border-stone-800 pb-1 text-lg font-bold">{s.slot.label}</h3>
            {s.zones
              .filter((z) => z.orders.length > 0)
              .map((z) => (
                <div key={z.zoneName} className="mt-3">
                  <h4 className="text-sm font-semibold uppercase tracking-wide text-stone-500">
                    {z.zoneName} ({z.orders.length})
                  </h4>
                  <table className="mt-1 w-full text-sm">
                    <thead className="text-left text-xs text-stone-500">
                      <tr>
                        <th className="w-6 print:table-cell">✓</th>
                        <th className="py-1 pr-2">Order</th>
                        <th className="pr-2">Recipient</th>
                        <th className="pr-2">Address</th>
                        <th className="pr-2">Notes</th>
                        <th className="print:hidden">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {z.orders.map((o) => (
                        <tr key={o.id} className="align-top">
                          <td className="py-1.5">☐</td>
                          <td className="py-1.5 pr-2 font-semibold">
                            <Link href={`/admin/orders/${o.id}`} className="print:no-underline hover:underline">
                              #{o.orderNumber}
                            </Link>
                          </td>
                          <td className="pr-2">
                            {o.recipientName}
                            <br />
                            <span className="text-xs">{o.recipientPhone}</span>
                          </td>
                          <td className="pr-2">
                            {o.addressLine1}
                            {o.addressLine2 ? `, ${o.addressLine2}` : ""}, {o.suburb} {o.postcode}
                          </td>
                          <td className="pr-2 text-xs">{o.deliveryNotes ?? ""}</td>
                          <td className="print:hidden">
                            <StatusBadge status={o.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </section>
        ))}
    </div>
  );
}
