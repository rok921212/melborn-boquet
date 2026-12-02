"use client";

import { formatAud, ORDER_STATUS_LABELS, type OrderDto, type OrderStatus } from "@bloom/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { dollarsToCents, formatDate, formatDateTime, useApiData } from "./hooks";
import { ACTION_LABELS, EventsTimeline, NEXT_STATUSES, OrderItems, useWrapRibbonNames } from "./OrderParts";
import { OrderPin } from "./map/OrderPin";
import { Btn, Card, ErrorBox, inputCls, labelCls, Loading, Notice, PageHeader, StatusBadge } from "./ui";

const PAID_LIKE: OrderStatus[] = ["PAID", "IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED"];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-sm">
      <dt className="text-stone-500">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  );
}

export function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, setData } = useApiData<{ order: OrderDto }>(`/admin/orders/${id}`);
  const names = useWrapRibbonNames();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [refundMode, setRefundMode] = useState<"full" | "partial">("full");
  const [refundAmount, setRefundAmount] = useState("");

  async function run(label: string, fn: () => Promise<{ order: OrderDto }>) {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const res = await fn();
      // PATCH/refund responses may omit events; refetch the full order to keep the timeline fresh.
      const full = await api.get<{ order: OrderDto }>(`/admin/orders/${id}`).catch(() => res);
      setData(full);
      setNotice(label);
      return true;
    } catch (e) {
      setActionError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  if (!data)
    return (
      <>
        <PageHeader title="Order" />
        <ErrorBox error={error} />
      </>
    );

  const o = data.order;
  const next = NEXT_STATUSES[o.status];
  const refundable = o.totalCents - o.refundedCents;
  const canRefund = refundable > 0 && (PAID_LIKE.includes(o.status) || (o.status === "CANCELLED" && Boolean(o.paidAt)));

  function changeStatus(to: OrderStatus) {
    if (to === "CANCELLED" && !window.confirm(`Cancel order #${o.orderNumber}? This does not refund the payment.`)) return;
    void run(`Status changed to ${ORDER_STATUS_LABELS[to]}`, () => api.patch(`/admin/orders/${o.id}`, { status: to }));
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    if (await run("Note added", () => api.patch(`/admin/orders/${o.id}`, { note: note.trim() }))) setNote("");
  }

  function refund(e: FormEvent) {
    e.preventDefault();
    let amountCents: number | undefined;
    if (refundMode === "partial") {
      const c = dollarsToCents(refundAmount);
      if (c === null || c < 1 || c > refundable) {
        setActionError(`Enter an amount between $0.01 and ${formatAud(refundable)}`);
        return;
      }
      amountCents = c;
    }
    const shown = formatAud(amountCents ?? refundable);
    if (!window.confirm(`Refund ${shown} to ${o.buyerEmail}?`)) return;
    void run(`Refunded ${shown}`, () => api.post(`/admin/orders/${o.id}/refund`, amountCents === undefined ? {} : { amountCents })).then((ok) => ok && setRefundAmount(""));
  }

  return (
    <>
      <PageHeader title={`Order #${o.orderNumber}`}>
        <StatusBadge status={o.status} />
        <Link href={`/admin/orders/${o.id}/print`} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50">
          Print order sheet
        </Link>
        <Link href="/admin/orders" className="text-sm text-stone-600 underline">
          All orders
        </Link>
      </PageHeader>

      <div className="mb-4 space-y-2">
        <ErrorBox error={actionError} />
        {notice ? <Notice>{notice}</Notice> : null}
        {o.needsAttention ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This order needs attention (e.g. stock went negative or it was paid after expiring). Check the timeline below.
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Items">
            <OrderItems order={o} names={names} />
          </Card>

          <Card title="Delivery">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="text-sm">
                <p className="font-semibold">{o.recipientName}</p>
                <p>{o.addressLine1}</p>
                {o.addressLine2 ? <p>{o.addressLine2}</p> : null}
                <p>
                  {o.suburb} VIC {o.postcode}
                </p>
                <p className="mt-1">
                  <a href={`tel:${o.recipientPhone}`} className="text-rose-800 underline">
                    {o.recipientPhone}
                  </a>
                </p>
                {o.deliveryNotes ? <p className="mt-2 text-stone-600">Notes: {o.deliveryNotes}</p> : null}
              </div>
              <div className="text-sm">
                <p className="font-semibold">{formatDate(o.deliveryDate)}</p>
                <p>{o.deliverySlot.label}</p>
                <p className="mt-3 text-xs font-semibold uppercase text-stone-500">Card message</p>
                <p className="whitespace-pre-wrap italic">{o.cardMessage || "— none —"}</p>
              </div>
            </div>
            <div className="mt-4 border-t border-stone-100 pt-3">
              <OrderPin order={o} />
            </div>
          </Card>

          <Card title="Timeline">
            <EventsTimeline events={o.events ?? []} />
            <form onSubmit={addNote} className="mt-4">
              <label htmlFor="order-note" className={labelCls}>
                Add an internal note
              </label>
              <textarea id="order-note" className={`${inputCls} mt-1`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              <Btn type="submit" className="mt-2" disabled={busy || !note.trim()}>
                Add note
              </Btn>
            </form>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Status">
            {next.length === 0 ? (
              <p className="text-sm text-stone-500">No further status changes for {ORDER_STATUS_LABELS[o.status].toLowerCase()} orders.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {next.map((s) => (
                  <Btn key={s} variant={s === "CANCELLED" ? "danger" : s === next[0] ? "primary" : "secondary"} disabled={busy} onClick={() => changeStatus(s)}>
                    {s === "IN_PREPARATION" && o.status === "OUT_FOR_DELIVERY" ? "Back to preparing" : (ACTION_LABELS[s] ?? ORDER_STATUS_LABELS[s])}
                  </Btn>
                ))}
              </div>
            )}
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-rose-700"
                checked={o.needsAttention}
                disabled={busy}
                onChange={(e) => {
                  const v = e.target.checked;
                  void run(v ? "Flagged as needing attention" : "Attention flag cleared", () => api.patch(`/admin/orders/${o.id}`, { needsAttention: v }));
                }}
              />
              Needs attention
            </label>
          </Card>

          <Card title="Payment">
            <dl>
              <Row label="Subtotal">{formatAud(o.subtotalCents)}</Row>
              <Row label="Delivery">{formatAud(o.deliveryFeeCents)}</Row>
              {o.discountCents > 0 ? <Row label={`Discount${o.couponCode ? ` (${o.couponCode})` : ""}`}>−{formatAud(o.discountCents)}</Row> : null}
              <div className="border-t border-stone-200 pt-1 font-semibold">
                <Row label="Total">{formatAud(o.totalCents)}</Row>
              </div>
              <Row label="incl. GST">{formatAud(o.gstCents)}</Row>
              {o.refundedCents > 0 ? <Row label="Refunded">{formatAud(o.refundedCents)}</Row> : null}
              <Row label="Paid">{o.paidAt ? formatDateTime(o.paidAt) : "—"}</Row>
            </dl>
            {canRefund ? (
              <form onSubmit={refund} className="mt-4 space-y-2 border-t border-stone-200 pt-3">
                <fieldset>
                  <legend className={labelCls}>Refund</legend>
                  <div className="mt-1 flex gap-4 text-sm">
                    <label className="inline-flex items-center gap-1.5">
                      <input type="radio" name="refund-mode" className="accent-rose-700" checked={refundMode === "full"} onChange={() => setRefundMode("full")} />
                      Full ({formatAud(refundable)})
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="radio" name="refund-mode" className="accent-rose-700" checked={refundMode === "partial"} onChange={() => setRefundMode("partial")} />
                      Partial
                    </label>
                  </div>
                </fieldset>
                {refundMode === "partial" ? (
                  <div>
                    <label htmlFor="refund-amount" className={labelCls}>
                      Amount (AUD)
                    </label>
                    <input id="refund-amount" inputMode="decimal" className={`${inputCls} mt-1`} placeholder="10.00" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
                  </div>
                ) : null}
                <Btn type="submit" variant="danger" disabled={busy}>
                  Refund
                </Btn>
              </form>
            ) : null}
          </Card>

          <Card title="Buyer">
            <p className="text-sm font-medium">{o.buyerName}</p>
            <p className="text-sm">
              <a href={`mailto:${o.buyerEmail}`} className="text-rose-800 underline">
                {o.buyerEmail}
              </a>
            </p>
            <p className="text-sm">{o.buyerPhone}</p>
            <p className="mt-2 text-xs text-stone-500">Placed {formatDateTime(o.createdAt)}</p>
          </Card>
        </div>
      </div>
    </>
  );
}
