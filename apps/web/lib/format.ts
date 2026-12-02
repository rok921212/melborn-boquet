/** Display a business-local YYYY-MM-DD date, e.g. "Fri 28 Nov". The date is a calendar date, so format it in UTC. */
export function formatYmd(ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString("en-AU", { ...opts, timeZone: "UTC" });
}

export const formatYmdLong = (ymd: string) =>
  formatYmd(ymd, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Display an ISO timestamp in Melbourne time. */
export function formatTimestamp(iso: string) {
  return new Date(iso).toLocaleString("en-AU", {
    timeZone: "Australia/Melbourne",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
