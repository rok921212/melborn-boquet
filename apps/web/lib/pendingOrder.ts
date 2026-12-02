"use client";

/**
 * Remembers the access token of the order just created at checkout (sessionStorage), so the order page
 * can clear the cart once payment is confirmed (Stripe redirects away before we get a chance).
 */
const KEY = "bloom-pending-order";

export function setPendingOrder(accessToken: string) {
  try {
    sessionStorage.setItem(KEY, accessToken);
  } catch {}
}

export function takePendingOrder(accessToken: string): boolean {
  try {
    if (sessionStorage.getItem(KEY) !== accessToken) return false;
    sessionStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
