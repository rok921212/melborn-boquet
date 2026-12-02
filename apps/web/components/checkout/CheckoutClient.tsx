"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  CheckoutRequestSchema,
  formatAud,
  type AddressDto,
  type AvailabilityDto,
  type CheckoutResponseDto,
  type GeocodeDto,
  type PlaceSuggestionDto,
} from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cartItems, useCart } from "@/stores/cartStore";
import { useSession } from "@/stores/sessionStore";
import { useHydrated } from "@/lib/useHydrated";
import { formatYmd } from "@/lib/format";
import { setPendingOrder } from "@/lib/pendingOrder";
import { issuesToErrors, type FieldErrors } from "@/lib/formErrors";
import { Alert, Button, ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { QuoteSummary } from "@/components/cart/QuoteSummary";
import { CartLineThumb } from "@/components/cart/CartLineThumb";
import { isPostcode, useQuote } from "@/components/cart/useQuote";
import { STRIPE_PUBLISHABLE_KEY, StripePayment } from "./StripePayment";
import { AddressAutocomplete, usePlacesSession } from "./AddressAutocomplete";
import { DeliveryPin, pinTooFar, useCheckPoint, type PinState } from "./DeliveryPin";

interface FormState {
  buyer: { name: string; email: string; phone: string };
  recipient: { name: string; phone: string; line1: string; line2: string; suburb: string; postcode: string };
  deliveryDate: string;
  deliverySlotId: string;
  deliveryNotes: string;
  cardMessage: string;
  couponCode: string;
}

type Errors = FieldErrors;

function issueMessages(details: unknown): string[] {
  const issues = (details as { issues?: unknown } | undefined)?.issues;
  if (!Array.isArray(issues)) return [];
  return issues.map((i) => (typeof i === "string" ? i : ((i as { message?: string }).message ?? String(i))));
}

export function CheckoutClient() {
  const router = useRouter();
  const hydrated = useHydrated();
  const lines = useCart((s) => s.lines);
  const cartPostcode = useCart((s) => s.postcode);
  const cartCoupon = useCart((s) => s.couponCode);
  const clearCart = useCart((s) => s.clear);
  const user = useSession((s) => s.user);
  const loadSession = useSession((s) => s.load);

  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<{ message: string; issues: string[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [order, setOrder] = useState<CheckoutResponseDto | null>(null);
  const [addresses, setAddresses] = useState<AddressDto[]>([]);
  const [availability, setAvailability] = useState<AvailabilityDto | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [availabilityNonce, setAvailabilityNonce] = useState(0);
  const [devPaying, setDevPaying] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Phase 9: address autocomplete session + optional drop-off pin.
  const placesSession = usePlacesSession();
  const [pinState, setPinState] = useState<PinState | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);

  // Initial form state comes from the (persisted) cart once it has hydrated.
  const state: FormState = form ?? {
    buyer: { name: "", email: "", phone: "" },
    recipient: { name: "", phone: "", line1: "", line2: "", suburb: "", postcode: cartPostcode },
    deliveryDate: "",
    deliverySlotId: "",
    deliveryNotes: "",
    cardMessage: "",
    couponCode: cartCoupon,
  };
  /** Apply a form change and clear the errors of the fields it touched. */
  const update = (fn: (s: FormState) => FormState, ...touched: string[]) => {
    setForm((prev) => fn(prev ?? state));
    if (touched.some((k) => errors[k])) {
      setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !touched.includes(k))));
    }
  };

  // Prefill buyer details and saved addresses for logged-in customers.
  useEffect(() => {
    let cancelled = false;
    void loadSession().then((u) => {
      if (cancelled || !u) return;
      // Untouched form: buyer is derived from the user below. Touched form: fill only empty fields.
      setForm((s) => {
        if (!s) return s;
        return {
          ...s,
          buyer: {
            name: s.buyer.name || u.name || "",
            email: s.buyer.email || u.email,
            phone: s.buyer.phone || u.phone || "",
          },
        };
      });
      api
        .get<{ addresses: AddressDto[] }>("/me/addresses")
        .then((r) => !cancelled && setAddresses(r.addresses))
        .catch(() => undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [loadSession]);

  const buyer = {
    name: state.buyer.name || (form ? "" : (user?.name ?? "")),
    email: state.buyer.email || (form ? "" : (user?.email ?? "")),
    phone: state.buyer.phone || (form ? "" : (user?.phone ?? "")),
  };

  const postcode = state.recipient.postcode.trim();
  const postcodeOk = isPostcode(postcode);

  // Delivery dates/slots for the recipient's postcode.
  useEffect(() => {
    if (!postcodeOk || order) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .get<AvailabilityDto>(`/delivery/availability?postcode=${encodeURIComponent(postcode)}`)
        .then((a) => {
          if (cancelled) return;
          setAvailability(a);
          setAvailabilityError(null);
        })
        .catch((e) => !cancelled && setAvailabilityError(errorMessage(e)));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [postcode, postcodeOk, order, availabilityNonce]);

  const pinCheck = useCheckPoint(order ? null : (pinState?.pin ?? null), postcode);
  const pinOutside = Boolean(pinState) && pinCheck.status === "outside";
  const pinNeedsNote = pinTooFar(pinState);

  const avail = availability && availability.postcode === postcode ? availability : null;
  const selectedDay = avail?.days.find((d) => d.date === state.deliveryDate) ?? null;
  const selectedSlot = selectedDay?.slots.find((s) => s.id === state.deliverySlotId) ?? null;

  const { quote, loading: quoteLoading } = useQuote(hydrated ? lines : [], {
    postcode,
    couponCode: state.couponCode,
    deliveryDate: selectedDay?.date,
    pin: pinState?.pin,
    enabled: !order,
  });

  if (!hydrated) return <p className="text-stone-500">Loading checkout…</p>;

  if (lines.length === 0 && !order) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-3xl bg-white p-8">
        <p className="text-stone-700">Your cart is empty.</p>
        <ButtonLink href="/shop">Shop bouquets</ButtonLink>
      </div>
    );
  }

  const setBuyer = (k: keyof FormState["buyer"], v: string) =>
    update((s) => ({ ...s, buyer: { ...buyer, [k]: v } }), `buyer.${k}`);
  const setRecipient = (k: keyof FormState["recipient"], v: string) =>
    update((s) => ({ ...s, buyer, recipient: { ...s.recipient, [k]: v } }), `recipient.${k}`);
  const err = (path: string) => errors[path] ?? null;

  async function selectSuggestion(s: PlaceSuggestionDto) {
    setGeocodeError(null);
    setGeocoding(true);
    // Fill what we know straight away; the geocode refines it.
    update((x) => ({ ...x, buyer, recipient: { ...x.recipient, line1: s.primary } }), "recipient.line1");
    try {
      const g = await api.get<GeocodeDto>(
        `/delivery/geocode?placeId=${encodeURIComponent(s.placeId)}&session=${encodeURIComponent(placesSession.get())}`,
      );
      update(
        (x) => ({
          ...x,
          buyer,
          recipient: {
            ...x.recipient,
            line1: g.line1 ?? s.primary,
            suburb: g.suburb ?? x.recipient.suburb,
            postcode: g.postcode ?? x.recipient.postcode,
          },
        }),
        "recipient.line1",
        "recipient.suburb",
        "recipient.postcode",
      );
      setPinState({ address: g, pin: { lat: g.lat, lng: g.lng } });
    } catch (e) {
      setGeocodeError(`We couldn't find that address on the map (${errorMessage(e)}). You can still type it in.`);
    } finally {
      setGeocoding(false);
      placesSession.renew(); // a geocode ends the Places session
    }
  }

  function applyAddress(id: string) {
    const a = addresses.find((x) => x.id === id);
    if (!a) return;
    setPinState(
      a.lat !== null && a.lng !== null
        ? {
            address: {
              placeId: a.placeId ?? "",
              lat: a.lat,
              lng: a.lng,
              line1: a.line1,
              suburb: a.suburb,
              postcode: a.postcode,
              formatted: `${a.line1}, ${a.suburb} VIC ${a.postcode}`,
            },
            pin: { lat: a.lat, lng: a.lng },
          }
        : null,
    );
    update((s) => ({
      ...s,
      buyer,
      recipient: {
        name: a.name,
        phone: a.phone ?? s.recipient.phone,
        line1: a.line1,
        line2: a.line2 ?? "",
        suburb: a.suburb,
        postcode: a.postcode,
      },
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const s = { ...state, buyer };
    const request = {
      items: cartItems(lines),
      buyer: s.buyer,
      recipient: { ...s.recipient, line2: s.recipient.line2.trim() || undefined },
      deliveryDate: selectedDay?.date ?? "",
      deliverySlotId: selectedSlot?.id ?? "",
      deliveryNotes: s.deliveryNotes.trim() || undefined,
      cardMessage: s.cardMessage.trim() || undefined,
      couponCode: s.couponCode.trim() || undefined,
      ...(pinState
        ? {
            deliveryLat: pinState.pin.lat,
            deliveryLng: pinState.pin.lng,
            geocodePlaceId: pinState.address.placeId || undefined,
          }
        : {}),
    };
    if (pinOutside) {
      setFormError({ message: "The drop-off pin is outside our delivery area. Move the pin or choose another address.", issues: [] });
      return;
    }
    const parsed = CheckoutRequestSchema.safeParse(request);
    const noteMissing = pinNeedsNote && !request.deliveryNotes;
    if (!parsed.success || noteMissing) {
      const errs = parsed.success ? {} : issuesToErrors(parsed.error.issues);
      if (errs.deliveryDate) errs.deliveryDate = "Choose a delivery date";
      if (errs.deliverySlotId) errs.deliverySlotId = "Choose a delivery time";
      if (noteMissing) errs.deliveryNotes = "The pin is far from the address — tell the driver where to drop off";
      setErrors(errs);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const res = await api.post<CheckoutResponseDto>("/checkout", parsed.data);
      setPendingOrder(res.accessToken);
      useCart.getState().setCouponCode(parsed.data.couponCode ?? "");
      setOrder(res);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "VALIDATION") setErrors(issuesToErrors(e.details));
        if (e.code === "SLOT_UNAVAILABLE") {
          update((x) => ({ ...x, buyer, deliverySlotId: "" }));
          setAvailabilityNonce((n) => n + 1);
        }
        if (e.code === "COUPON_INVALID") setErrors({ couponCode: e.message });
        if (e.code === "PIN_NOTE_REQUIRED") {
          setErrors({ deliveryNotes: "The pin is far from the address — tell the driver where to drop off" });
          requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
        }
        setFormError({ message: e.message, issues: e.code === "CART_INVALID" ? issueMessages(e.details) : [] });
      } else {
        setFormError({ message: errorMessage(e), issues: [] });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function simulatePayment() {
    if (!order) return;
    setDevPaying(true);
    try {
      await api.post(`/dev/orders/${order.accessToken}/pay`);
      clearCart();
      router.push(`/order/${order.accessToken}`);
    } catch (e) {
      setFormError({ message: errorMessage(e), issues: [] });
      setDevPaying(false);
    }
  }

  const summary = (
    <aside className="flex flex-col gap-4 rounded-3xl border border-stone-200 bg-white p-5 lg:sticky lg:top-24">
      <h2 className="text-lg font-semibold">Order summary</h2>
      <ul className="flex flex-col gap-3">
        {lines.map((l) => (
          <li key={l.key} className="flex items-center gap-3 text-sm">
            <CartLineThumb url={l.thumbnailUrl} type={l.item.type} name={l.name} />
            <span className="flex-1">
              {l.name} <span className="text-stone-500">× {l.item.quantity}</span>
            </span>
          </li>
        ))}
      </ul>
      {!order && (
        <Link href="/cart" className="text-sm text-stone-600 underline">
          Edit cart
        </Link>
      )}
      {quote && quote.issues.length > 0 && !order && (
        <Alert tone="warning">
          <ul className="list-disc pl-4">
            {quote.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </Alert>
      )}
      {order ? (
        <div className="flex justify-between border-t border-stone-200 pt-3 font-semibold">
          <span>Total</span>
          <span>{formatAud(order.totalCents)}</span>
        </div>
      ) : (
        <QuoteSummary quote={quote} loading={quoteLoading} />
      )}
    </aside>
  );

  if (order) {
    const stripeReady = !!order.clientSecret && !!STRIPE_PUBLISHABLE_KEY;
    return (
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <section className="flex flex-col gap-5 rounded-3xl border border-stone-200 bg-white p-5 sm:p-8" aria-labelledby="pay-title">
          <div>
            <h2 id="pay-title" className="text-2xl font-semibold">
              Payment
            </h2>
            <p className="text-sm text-stone-600">
              Order #{order.orderNumber} is reserved. Complete payment to confirm your delivery slot.
            </p>
          </div>
          {formError && <Alert tone="error">{formError.message}</Alert>}
          {stripeReady ? (
            <StripePayment clientSecret={order.clientSecret!} accessToken={order.accessToken} totalCents={order.totalCents} />
          ) : order.devPayment ? (
            <div className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 p-5">
              <p className="text-sm font-semibold uppercase tracking-wide text-amber-900">Development mode</p>
              <p className="text-sm text-amber-900">
                Stripe isn&apos;t configured, so no real payment is taken. This button marks the order as paid, exactly as the
                Stripe webhook would.
              </p>
              <Button onClick={simulatePayment} loading={devPaying} size="lg" data-testid="simulate-payment">
                Simulate payment (dev mode)
              </Button>
            </div>
          ) : (
            <Alert tone="error">
              Online payment isn&apos;t available right now. Please contact us to complete order #{order.orderNumber}.
            </Alert>
          )}
        </section>
        {summary}
      </div>
    );
  }

  const field = (
    group: "buyer" | "recipient",
    key: string,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    optional = false,
  ) => {
    const value = group === "buyer" ? buyer[key as keyof typeof buyer] : state.recipient[key as keyof FormState["recipient"]];
    return (
      <Field label={label} error={err(`${group}.${key}`)} optional={optional}>
        <Input
          name={`${group}.${key}`}
          value={value}
          onChange={(e) =>
            group === "buyer"
              ? setBuyer(key as keyof FormState["buyer"], e.target.value)
              : setRecipient(key as keyof FormState["recipient"], e.target.value)
          }
          {...props}
        />
      </Field>
    );
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <form ref={formRef} onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-6" aria-label="Checkout">
        <fieldset className="flex min-w-0 flex-col gap-4 rounded-3xl border border-stone-200 bg-white p-5 sm:p-8">
          <legend className="sr-only">Your details</legend>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold">Your details</h2>
            {!user && (
              <p className="text-sm text-stone-600">
                No account needed.{" "}
                <Link href="/account/login?next=/checkout" className="underline">
                  Sign in
                </Link>
              </p>
            )}
          </div>
          {field("buyer", "name", "Full name", { autoComplete: "name" })}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("buyer", "email", "Email", { type: "email", autoComplete: "email" })}
            {field("buyer", "phone", "Phone", { type: "tel", autoComplete: "tel", placeholder: "04xx xxx xxx" })}
          </div>
        </fieldset>

        <fieldset className="flex min-w-0 flex-col gap-4 rounded-3xl border border-stone-200 bg-white p-5 sm:p-8">
          <legend className="sr-only">Recipient</legend>
          <h2 className="text-xl font-semibold">Who are the flowers for?</h2>
          {addresses.length > 0 && (
            <Field label="Use a saved address" optional>
              <Select defaultValue="" onChange={(e) => applyAddress(e.target.value)}>
                <option value="">Choose…</option>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label ? `${a.label} — ` : ""}
                    {a.name}, {a.line1}, {a.suburb}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("recipient", "name", "Recipient name", { autoComplete: "off" })}
            {field("recipient", "phone", "Recipient phone", { type: "tel", autoComplete: "off" })}
          </div>
          <Field
            label="Street address"
            error={err("recipient.line1")}
            hint={geocoding ? "Finding the address on the map…" : "Start typing and pick your address to place a drop-off pin, or just type it in."}
          >
            <AddressAutocomplete
              name="recipient.line1"
              value={state.recipient.line1}
              session={placesSession}
              onChange={(v) => {
                setRecipient("line1", v);
                if (pinState) setPinState(null); // a new address → the old pin no longer applies
              }}
              onSelect={(sug) => void selectSuggestion(sug)}
            />
          </Field>
          {geocodeError && <p className="text-sm text-stone-600">{geocodeError}</p>}
          {field("recipient", "line2", "Apartment, unit, business", { autoComplete: "address-line2" }, true)}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("recipient", "suburb", "Suburb", { autoComplete: "address-level2" })}
            {field("recipient", "postcode", "Postcode", {
              inputMode: "numeric",
              maxLength: 4,
              autoComplete: "postal-code",
            })}
          </div>
          {pinState && (
            <DeliveryPin value={pinState} onChange={setPinState} onRemove={() => setPinState(null)} check={pinCheck} />
          )}
        </fieldset>

        <fieldset className="flex min-w-0 flex-col gap-4 rounded-3xl border border-stone-200 bg-white p-5 sm:p-8">
          <legend className="sr-only">Delivery</legend>
          <h2 className="text-xl font-semibold">Delivery</h2>
          {!postcodeOk ? (
            <p className="text-sm text-stone-600">Enter the recipient&apos;s postcode to see delivery dates.</p>
          ) : availabilityError ? (
            <Alert tone="error">Couldn&apos;t load delivery dates: {availabilityError}</Alert>
          ) : !avail ? (
            <p className="text-sm text-stone-500">Loading delivery dates…</p>
          ) : !avail.delivers ? (
            <Alert tone="warning">
              Sorry, we don&apos;t deliver to {postcode} yet. <Link href="/delivery" className="underline">See delivery areas</Link>
            </Alert>
          ) : avail.days.length === 0 ? (
            <Alert tone="warning">No delivery dates are available right now. Please check back soon.</Alert>
          ) : (
            <>
              <div
                role="radiogroup"
                aria-label="Delivery date"
                aria-invalid={err("deliveryDate") ? true : undefined}
                tabIndex={-1}
                className="flex flex-col gap-2 outline-none"
              >
                <p className="text-sm font-medium text-stone-800">Date</p>
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
                  {avail.days.map((d) => {
                    const selected = d.date === selectedDay?.date;
                    return (
                      <button
                        key={d.date}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() =>
                          update((s) => ({
                            ...s,
                            buyer,
                            deliveryDate: d.date,
                            deliverySlotId: d.slots.some((x) => x.id === s.deliverySlotId) ? s.deliverySlotId : "",
                          }), "deliveryDate")
                        }
                        className={`flex min-w-20 shrink-0 flex-col items-center rounded-2xl border px-3 py-2 text-sm ${
                          selected ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white hover:border-stone-500"
                        }`}
                      >
                        <span>{formatYmd(d.date, { weekday: "short" })}</span>
                        <span className="text-lg font-semibold">{formatYmd(d.date, { day: "numeric" })}</span>
                        <span className="text-xs">{formatYmd(d.date, { month: "short" })}</span>
                        {d.surchargeCents > 0 && (
                          <span className={`text-[10px] ${selected ? "text-rose-200" : "text-rose-700"}`}>
                            +{formatAud(d.surchargeCents)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {err("deliveryDate") && <p className="text-xs font-medium text-red-700">{err("deliveryDate")}</p>}
              </div>
              {selectedDay && (
                <div
                  role="radiogroup"
                  aria-label="Delivery time"
                  aria-invalid={err("deliverySlotId") ? true : undefined}
                  tabIndex={-1}
                  className="flex flex-col gap-2 outline-none"
                >
                  <p className="text-sm font-medium text-stone-800">Time</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {selectedDay.slots.map((slot) => {
                      const selected = slot.id === selectedSlot?.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => update((s) => ({ ...s, buyer, deliverySlotId: slot.id }), "deliverySlotId")}
                          className={`rounded-2xl border px-3 py-2.5 text-sm ${
                            selected ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white hover:border-stone-500"
                          }`}
                        >
                          <span className="font-medium">{slot.label}</span>
                          {slot.remaining <= 3 && (
                            <span className={`block text-xs ${selected ? "text-stone-300" : "text-rose-700"}`}>
                              Only {slot.remaining} left
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {err("deliverySlotId") && <p className="text-xs font-medium text-red-700">{err("deliverySlotId")}</p>}
                </div>
              )}
              {!selectedDay && err("deliverySlotId") && !err("deliveryDate") && (
                <p className="text-xs font-medium text-red-700">{err("deliverySlotId")}</p>
              )}
            </>
          )}
          <Field
            label="Delivery instructions"
            optional={!pinNeedsNote}
            error={err("deliveryNotes")}
            hint={pinNeedsNote ? "Required: your pin is far from the address, so tell the driver where to go." : "e.g. leave with reception, gate code"}
          >
            <Textarea
              maxLength={500}
              value={state.deliveryNotes}
              onChange={(e) => update((s) => ({ ...s, buyer, deliveryNotes: e.target.value }))}
            />
          </Field>
        </fieldset>

        <fieldset className="flex min-w-0 flex-col gap-4 rounded-3xl border border-stone-200 bg-white p-5 sm:p-8">
          <legend className="sr-only">Card and coupon</legend>
          <h2 className="text-xl font-semibold">Gift card message</h2>
          <Field
            label="Message"
            optional
            error={err("cardMessage")}
            hint={`${state.cardMessage.length}/250 · We hand-write this on a card.`}
          >
            <Textarea
              maxLength={250}
              value={state.cardMessage}
              onChange={(e) => update((s) => ({ ...s, buyer, cardMessage: e.target.value }))}
            />
          </Field>
          <Field
            label="Coupon code"
            optional
            error={err("couponCode") ?? (quote?.coupon && !quote.coupon.valid ? (quote.coupon.message ?? "That code isn't valid") : null)}
          >
            <Input
              value={state.couponCode}
              autoComplete="off"
              onChange={(e) => update((s) => ({ ...s, buyer, couponCode: e.target.value.toUpperCase() }), "couponCode")}
            />
          </Field>
        </fieldset>

        {formError && (
          <Alert tone="error">
            <p>{formError.message}</p>
            {formError.issues.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {formError.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            )}
          </Alert>
        )}
        {Object.keys(errors).length > 0 && !formError && (
          <Alert tone="error">Please check the highlighted fields.</Alert>
        )}

        <Button type="submit" size="lg" loading={submitting} disabled={pinOutside} data-testid="place-order">
          Continue to payment{quote ? ` · ${formatAud(quote.totalCents)}` : ""}
        </Button>
        <p className="text-center text-xs text-stone-500">
          By placing an order you agree to our <Link href="/terms" className="underline">terms</Link>. Flowers may be
          substituted with similar ones of equal or greater value.
        </p>
      </form>
      {summary}
    </div>
  );
}
