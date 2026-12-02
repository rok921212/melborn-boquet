"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { formatAud, ORDER_STATUS_LABELS, type OrderDto, type OrderStatus } from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatTimestamp, formatYmdLong } from "@/lib/format";
import { takePendingOrder } from "@/lib/pendingOrder";
import { useCart } from "@/stores/cartStore";
import { useSession } from "@/stores/sessionStore";
import { Alert, ButtonLink } from "@/components/ui";
import { CartLineThumb } from "@/components/cart/CartLineThumb";
import { LazyStaticPinMap } from "@/components/map/lazy";

const TIMELINE: OrderStatus[] = ["PENDING_PAYMENT", "PAID", "IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED"];
const POLL_MS = 3000;
const MAX_POLLS = 100; // ~5 minutes

type LoadState = { kind: "loading" } | { kind: "notFound" } | { kind: "error"; message: string } | { kind: "ok"; order: OrderDto };

export function OrderTracker({ token }: { token: string }) {
  const searchParams = useSearchParams();
  const redirectStatus = searchParams.get("redirect_status");
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const clearCart = useCart((s) => s.clear);
  const user = useSession((s) => s.user);
  const sessionStatus = useSession((s) => s.status);
  const loadSession = useSession((s) => s.load);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;

    const tick = async () => {
      try {
        const { order } = await api.get<{ order: OrderDto }>(`/orders/track/${encodeURIComponent(token)}`);
        if (cancelled) return;
        setState({ kind: "ok", order });
        const paidLike = order.status !== "PENDING_PAYMENT" && order.status !== "CANCELLED";
        if ((paidLike || redirectStatus === "succeeded") && takePendingOrder(token)) clearCart();
        if (order.status === "PENDING_PAYMENT" && redirectStatus !== "failed" && ++polls < MAX_POLLS) {
          timer = setTimeout(tick, POLL_MS);
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 404) setState({ kind: "notFound" });
        else setState({ kind: "error", message: errorMessage(e) });
      }
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, redirectStatus, clearCart]);

  if (state.kind === "loading") return <p className="text-stone-500">Loading your order…</p>;
  if (state.kind === "notFound") {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-3xl font-semibold">Order not found</h1>
        <p className="text-stone-600">Check the link in your confirmation email, or contact us and we&apos;ll help.</p>
        <ButtonLink href="/shop">Back to the shop</ButtonLink>
      </div>
    );
  }
  if (state.kind === "error") return <Alert tone="error">Couldn&apos;t load your order: {state.message}</Alert>;

  const { order } = state;
  const stepIndex = TIMELINE.indexOf(order.status);
  const ended = order.status === "CANCELLED" || order.status === "REFUNDED";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium uppercase tracking-widest text-rose-700">Order #{order.orderNumber}</p>
        <h1 className="text-3xl font-semibold text-stone-900" data-testid="order-status">
          {order.status === "PENDING_PAYMENT"
            ? "Confirming your payment…"
            : ended
              ? `Order ${ORDER_STATUS_LABELS[order.status].toLowerCase()}`
              : `Thank you, ${order.buyerName.split(" ")[0]}!`}
        </h1>
        <p className="text-stone-600">
          Placed {formatTimestamp(order.createdAt)}. A confirmation has been sent to {order.buyerEmail}.
        </p>
      </header>

      {order.status === "PENDING_PAYMENT" && redirectStatus === "failed" && (
        <Alert tone="error">
          Your payment didn&apos;t go through. <Link href="/checkout" className="underline">Return to checkout</Link> to try
          again.
        </Alert>
      )}
      {order.status === "PENDING_PAYMENT" && redirectStatus !== "failed" && (
        <Alert tone="info">This page updates automatically once your payment is confirmed. It usually takes a few seconds.</Alert>
      )}
      {order.needsAttention && !ended && (
        <Alert tone="warning">
          We&apos;re checking stock for your order and may contact you about a similar substitution.
        </Alert>
      )}

      {ended ? (
        <Alert tone="warning">
          This order is {ORDER_STATUS_LABELS[order.status].toLowerCase()}.
          {order.refundedCents > 0 && ` ${formatAud(order.refundedCents)} has been refunded.`}
        </Alert>
      ) : (
        <ol className="grid grid-cols-5 gap-1" aria-label="Order progress">
          {TIMELINE.map((s, i) => {
            const done = i <= stepIndex;
            const current = i === stepIndex;
            return (
              <li key={s} className="flex flex-col gap-2" aria-current={current ? "step" : undefined}>
                <span className={`h-1.5 rounded-full ${done ? "bg-rose-600" : "bg-stone-200"}`} />
                <span className={`text-xs sm:text-sm ${current ? "font-semibold text-stone-900" : done ? "text-stone-700" : "text-stone-400"}`}>
                  {ORDER_STATUS_LABELS[s]}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {order.refundedCents > 0 && !ended && (
        <p className="text-sm text-stone-600">{formatAud(order.refundedCents)} has been refunded to your card.</p>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="flex flex-col gap-3 rounded-3xl border border-stone-200 bg-white p-5" aria-labelledby="delivery-h">
          <h2 id="delivery-h" className="text-lg font-semibold">
            Delivery
          </h2>
          <dl className="grid gap-2 text-sm">
            <div>
              <dt className="text-stone-500">When</dt>
              <dd>
                {formatYmdLong(order.deliveryDate)}, {order.deliverySlot.label}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">To</dt>
              <dd>
                {order.recipientName}
                <br />
                {order.addressLine1}
                {order.addressLine2 && (
                  <>
                    <br />
                    {order.addressLine2}
                  </>
                )}
                <br />
                {order.suburb} VIC {order.postcode}
              </dd>
            </div>
            {order.deliveryLat !== null && order.deliveryLng !== null && (
              <div className="flex flex-col gap-1.5">
                <dt className="text-stone-500">Drop-off spot</dt>
                <dd>
                  <LazyStaticPinMap
                    pin={{ lat: order.deliveryLat, lng: order.deliveryLng }}
                    label="Map of the drop-off spot"
                    height={180}
                  />
                  <span className="mt-1 block text-xs text-stone-500">
                    Only you (with this link) and our team can see this pin. We remove it 90 days after delivery.
                  </span>
                </dd>
              </div>
            )}
            {order.deliveryNotes && (
              <div>
                <dt className="text-stone-500">Instructions</dt>
                <dd>{order.deliveryNotes}</dd>
              </div>
            )}
            {order.cardMessage && (
              <div>
                <dt className="text-stone-500">Card message</dt>
                <dd className="whitespace-pre-line italic">“{order.cardMessage}”</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="flex flex-col gap-3 rounded-3xl border border-stone-200 bg-white p-5" aria-labelledby="items-h">
          <h2 id="items-h" className="text-lg font-semibold">
            Items
          </h2>
          <ul className="flex flex-col gap-3">
            {order.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 text-sm">
                <CartLineThumb url={i.thumbnailUrl} type={i.type} name={i.name} />
                <span className="flex-1">
                  {i.name} <span className="text-stone-500">× {i.quantity}</span>
                </span>
                <span>{formatAud(i.unitPriceCents * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <dl className="flex flex-col gap-1 border-t border-stone-200 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-stone-600">Subtotal</dt>
              <dd>{formatAud(order.subtotalCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-600">Delivery</dt>
              <dd>{formatAud(order.deliveryFeeCents)}</dd>
            </div>
            {order.discountCents > 0 && (
              <div className="flex justify-between text-emerald-800">
                <dt>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</dt>
                <dd>−{formatAud(order.discountCents)}</dd>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-semibold">
              <dt>Total</dt>
              <dd>{formatAud(order.totalCents)}</dd>
            </div>
            <p className="text-right text-xs text-stone-500">Includes GST of {formatAud(order.gstCents)}</p>
          </dl>
        </section>
      </div>

      {sessionStatus === "ready" && !user && (
        <section className="flex flex-col items-start gap-3 rounded-3xl bg-rose-50 p-6">
          <h2 className="text-lg font-semibold">Create an account to track orders and save designs</h2>
          <p className="text-sm text-stone-700">
            Use {order.buyerEmail} and this order will appear in your order history once you verify your email.
          </p>
          <ButtonLink href={`/account/register?email=${encodeURIComponent(order.buyerEmail)}`} variant="primary">
            Create an account
          </ButtonLink>
        </section>
      )}
      <p className="text-sm text-stone-500">
        Keep this page&apos;s link to check on your order at any time. Questions? Reply to your confirmation email.
      </p>
    </div>
  );
}
