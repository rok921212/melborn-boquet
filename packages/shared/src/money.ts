/** All money is integer cents, AUD, GST-inclusive. */

const audFormatter = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" });

export function formatAud(cents: number): string {
  return audFormatter.format(cents / 100);
}

/** GST component of a GST-inclusive amount (1/11th in Australia). */
export function gstFromInclusive(totalCents: number): number {
  return Math.round(totalCents / 11);
}

export function assertCents(value: number, label = "amount"): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer number of cents, got ${value}`);
  }
}
