"use client";

import { useEffect, useState } from "react";
import type { QuoteDto } from "@bloom/shared";
import { api, errorMessage } from "@/lib/api";
import { cartItems, type CartLine } from "@/stores/cartStore";

export const isPostcode = (p: string) => /^3\d{3}$/.test(p.trim());

interface QuoteState {
  quote: QuoteDto | null;
  loading: boolean;
  error: string | null;
}

/**
 * Live server totals from POST /cart/quote, debounced. The API is the source of truth for prices;
 * cart-line prices are only previews.
 */
export function useQuote(
  lines: CartLine[],
  opts: {
    postcode?: string;
    couponCode?: string;
    deliveryDate?: string;
    /** Phase 9 drop-off pin: the API prices delivery by the pin's zone. */
    pin?: { lat: number; lng: number } | null;
    enabled?: boolean;
    delayMs?: number;
  } = {},
): QuoteState {
  const { postcode = "", couponCode = "", deliveryDate, pin, enabled = true, delayMs = 400 } = opts;
  const [state, setState] = useState<QuoteState>({ quote: null, loading: false, error: null });
  const body = JSON.stringify({
    items: cartItems(lines),
    postcode: isPostcode(postcode) ? postcode.trim() : undefined,
    couponCode: couponCode.trim() || undefined,
    deliveryDate,
    deliveryLat: pin?.lat,
    deliveryLng: pin?.lng,
  });
  const empty = lines.length === 0;

  useEffect(() => {
    if (!enabled || empty) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setState((s) => ({ ...s, loading: true }));
      api
        .post<QuoteDto>("/cart/quote", JSON.parse(body))
        .then((quote) => !cancelled && setState({ quote, loading: false, error: null }))
        .catch((e) => !cancelled && setState((s) => ({ ...s, loading: false, error: errorMessage(e) })));
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [body, enabled, empty, delayMs]);

  if (empty) return { quote: null, loading: false, error: null };
  return state;
}
