import Stripe from "stripe";
import { env } from "./env.js";

let client: Stripe | null = null;

/** Stripe client, or null when STRIPE_SECRET_KEY is not set (dev payment mode). */
export function getStripe(): Stripe | null {
  if (!env.STRIPE_SECRET_KEY) return null;
  client ??= new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 20_000 });
  return client;
}

export function requireStripe(): Stripe {
  const s = getStripe();
  if (!s) throw new Error("Stripe is not configured (STRIPE_SECRET_KEY)");
  return s;
}

export type { Stripe };
