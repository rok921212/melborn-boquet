import { formatAud, type QuoteDto } from "@bloom/shared";

/** Subtotal / delivery / discount / total with the GST line. */
export function QuoteSummary({ quote, loading }: { quote: QuoteDto | null; loading?: boolean }) {
  if (!quote) {
    return <p className="text-sm text-stone-500">{loading ? "Calculating totals…" : "Totals will appear here."}</p>;
  }
  return (
    <dl className={`flex flex-col gap-1.5 text-sm ${loading ? "opacity-60" : ""}`} aria-live="polite" aria-busy={loading || undefined}>
      <div className="flex justify-between">
        <dt className="text-stone-600">Subtotal</dt>
        <dd>{formatAud(quote.subtotalCents)}</dd>
      </div>
      <div className="flex justify-between">
        <dt className="text-stone-600">
          Delivery{quote.delivery?.zoneName ? ` (${quote.delivery.zoneName})` : ""}
        </dt>
        <dd>{quote.delivery?.delivers ? formatAud(quote.deliveryFeeCents) : "Enter postcode"}</dd>
      </div>
      {quote.discountCents > 0 && (
        <div className="flex justify-between text-emerald-800">
          <dt>Discount{quote.coupon?.code ? ` (${quote.coupon.code})` : ""}</dt>
          <dd>−{formatAud(quote.discountCents)}</dd>
        </div>
      )}
      <div className="mt-1 flex justify-between border-t border-stone-200 pt-2 text-base font-semibold text-stone-900">
        <dt>Total</dt>
        <dd data-testid="quote-total">{formatAud(quote.totalCents)}</dd>
      </div>
      <p className="text-right text-xs text-stone-500">Includes GST of {formatAud(quote.gstCents)}</p>
    </dl>
  );
}
