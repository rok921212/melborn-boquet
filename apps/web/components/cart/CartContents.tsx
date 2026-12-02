"use client";

import Link from "next/link";
import { useState } from "react";
import { formatAud } from "@bloom/shared";
import { refIdOf, useCart } from "@/stores/cartStore";
import { useHydrated } from "@/lib/useHydrated";
import { Alert, Button, ButtonLink, Field, Input } from "@/components/ui";
import { CartLineThumb } from "./CartLineThumb";
import { QuoteSummary } from "./QuoteSummary";
import { isPostcode, useQuote } from "./useQuote";

/** Cart lines + postcode/coupon + live server totals. Used by the drawer and /cart. */
export function CartContents({ variant = "page", onNavigate }: { variant?: "page" | "drawer"; onNavigate?: () => void }) {
  const hydrated = useHydrated();
  const lines = useCart((s) => s.lines);
  const postcode = useCart((s) => s.postcode);
  const couponCode = useCart((s) => s.couponCode);
  const setQty = useCart((s) => s.setQty);
  const remove = useCart((s) => s.remove);
  const setPostcode = useCart((s) => s.setPostcode);
  const setCouponCode = useCart((s) => s.setCouponCode);
  const [couponDraft, setCouponDraft] = useState<string | null>(null);
  const { quote, loading, error } = useQuote(hydrated ? lines : [], { postcode, couponCode });

  if (!hydrated) return <p className="text-sm text-stone-500">Loading your cart…</p>;

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-stone-600">Your cart is empty.</p>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/shop" onClick={onNavigate}>
            Shop bouquets
          </ButtonLink>
          <ButtonLink href="/builder" variant="secondary" onClick={onNavigate}>
            Design your own
          </ButtonLink>
        </div>
      </div>
    );
  }

  const quoteLine = (type: string, refId: string) => quote?.lines.find((l) => l.type === type && l.refId === refId);
  const postcodeError = postcode && !isPostcode(postcode) ? "Enter a 4-digit Victorian postcode" : null;
  const coupon = couponDraft ?? couponCode;
  const couponInvalid = quote?.coupon && !quote.coupon.valid;
  const anyUnavailable = quote?.lines.some((l) => !l.available) ?? false;

  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col divide-y divide-stone-200" aria-label="Cart items">
        {lines.map((line) => {
          const q = quoteLine(line.item.type, refIdOf(line.item));
          const unavailable = q ? !q.available : false;
          const unit = q?.unitPriceCents ?? line.unitPriceCents;
          return (
            <li key={line.key} className="flex gap-3 py-3" data-testid="cart-line">
              <CartLineThumb url={line.thumbnailUrl} type={line.item.type} name={line.name} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-stone-900">
                    {line.name}
                    {line.item.type === "CUSTOM_DESIGN" && (
                      <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-800">Custom</span>
                    )}
                  </p>
                  <p className="shrink-0 text-sm font-medium">
                    {formatAud(q?.lineTotalCents ?? unit * line.item.quantity)}
                  </p>
                </div>
                {unavailable && (
                  <p className="text-xs font-medium text-red-700">No longer available. Please remove it to continue.</p>
                )}
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="flex items-center rounded-full border border-stone-300"
                    role="group"
                    aria-label={`Quantity of ${line.name}`}
                  >
                    <button
                      type="button"
                      className="px-3 py-1 text-lg leading-none disabled:opacity-40"
                      onClick={() => setQty(line.key, line.item.quantity - 1)}
                      disabled={line.item.quantity <= 1}
                      aria-label={`Decrease quantity of ${line.name}`}
                    >
                      −
                    </button>
                    <span className="min-w-6 text-center text-sm" aria-live="polite">
                      {line.item.quantity}
                    </span>
                    <button
                      type="button"
                      className="px-3 py-1 text-lg leading-none"
                      onClick={() => setQty(line.key, line.item.quantity + 1)}
                      aria-label={`Increase quantity of ${line.name}`}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(line.key)}
                    className="text-sm text-stone-600 underline-offset-2 hover:text-red-700 hover:underline"
                  >
                    Remove<span className="sr-only"> {line.name}</span>
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className={`grid items-start gap-4 ${variant === "page" ? "sm:grid-cols-2" : ""}`}>
        <Field
          label="Delivery postcode"
          error={postcodeError ?? (quote?.delivery && !quote.delivery.delivers ? "We don't deliver there yet." : null)}
          hint="Melbourne metro postcodes"
        >
          <Input
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={4}
            placeholder="3121"
            value={postcode}
            onChange={(e) => setPostcode(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            setCouponCode(coupon.trim().toUpperCase());
            setCouponDraft(null);
          }}
        >
          <div className="flex items-end gap-2">
            <Field label="Coupon code" optional className="flex-1">
              <Input
                value={coupon}
                onChange={(e) => setCouponDraft(e.target.value)}
                autoComplete="off"
                aria-invalid={couponInvalid || undefined}
              />
            </Field>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </div>
          {couponInvalid && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {quote?.coupon?.message ?? "That code isn't valid"}
            </p>
          )}
          {quote?.coupon?.valid && <p className="text-xs text-emerald-800">Code {quote.coupon.code} applied</p>}
        </form>
      </div>

      {error && <Alert tone="error">Couldn&apos;t update totals: {error}</Alert>}
      {quote && quote.issues.length > 0 && (
        <Alert tone="warning">
          <ul className="list-disc pl-4">
            {quote.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </Alert>
      )}

      <QuoteSummary quote={quote} loading={loading} />

      <div className="flex flex-col gap-2">
        {anyUnavailable ? (
          <Button disabled size="lg">
            Checkout
          </Button>
        ) : (
          <ButtonLink href="/checkout" size="lg" onClick={onNavigate} data-testid="checkout-link">
            Checkout
          </ButtonLink>
        )}
        {variant === "drawer" && (
          <Link href="/cart" onClick={onNavigate} className="text-center text-sm text-stone-600 hover:underline">
            View full cart
          </Link>
        )}
      </div>
    </div>
  );
}
