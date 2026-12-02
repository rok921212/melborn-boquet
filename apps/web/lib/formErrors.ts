export type FieldErrors = Record<string, string>;

/** Zod issues (client-side safeParse or the API's VALIDATION details) → { "buyer.email": "Enter a valid email" }. */
export function issuesToErrors(issues: unknown): FieldErrors {
  const errors: FieldErrors = {};
  const list = Array.isArray(issues) ? issues : (issues as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(list)) return errors;
  for (const i of list as { path?: PropertyKey[]; message?: string }[]) {
    const key = (i.path ?? []).map(String).join(".");
    if (key && !errors[key]) errors[key] = i.message ?? "Invalid";
  }
  return errors;
}

/** Only allow same-site relative redirects (prevents open redirects via ?next=). */
export function safeNext(next: string | null | undefined, fallback = "/account"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
