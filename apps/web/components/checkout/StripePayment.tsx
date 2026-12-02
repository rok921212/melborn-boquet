"use client";

import { useState } from "react";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { formatAud } from "@bloom/shared";
import { Alert, Button } from "@/components/ui";

export const STRIPE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

let stripePromise: Promise<Stripe | null> | null = null;
const getStripe = () => (stripePromise ??= loadStripe(STRIPE_PUBLISHABLE_KEY));

interface Props {
  clientSecret: string;
  accessToken: string;
  totalCents: number;
}

/** Stripe Payment Element: Card, Apple Pay, Google Pay and Afterpay via automatic payment methods. */
export function StripePayment(props: Props) {
  return (
    <Elements
      stripe={getStripe()}
      options={{
        clientSecret: props.clientSecret,
        appearance: {
          theme: "stripe",
          variables: { colorPrimary: "#1c1917", borderRadius: "12px", fontFamily: "system-ui, sans-serif" },
        },
      }}
    >
      <PaymentForm {...props} />
    </Elements>
  );
}

function PaymentForm({ accessToken, totalCents }: Props) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setSubmitting(true);
    setError(null);
    // On success Stripe redirects to the order page; it only returns here on an error.
    const { error: err } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${window.location.origin}/order/${accessToken}` },
    });
    setError(err.message ?? "Payment failed. Please try again.");
    setSubmitting(false);
  }

  return (
    <form onSubmit={pay} className="flex flex-col gap-4">
      <PaymentElement options={{ layout: "tabs" }} onReady={() => setReady(true)} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" disabled={!stripe || !ready} loading={submitting} data-testid="pay-now">
        Pay {formatAud(totalCents)}
      </Button>
      <p className="text-center text-xs text-stone-500">Payments are processed securely by Stripe.</p>
    </form>
  );
}
