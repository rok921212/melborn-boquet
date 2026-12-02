import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { env } from "./env.js";

/** Business-local (Melbourne) "now", correct across AEST/AEDT changes. */
export function businessNow(at: Date = new Date()) {
  const local = new TZDate(at, env.BUSINESS_TIMEZONE);
  return {
    today: format(local, "yyyy-MM-dd"),
    time: format(local, "HH:mm"),
  };
}

/** Pretty date for emails and pages, e.g. "Tue 1 Dec 2026". */
export function formatYmd(ymd: string): string {
  return format(new Date(`${ymd}T12:00:00Z`), "EEE d MMM yyyy");
}
