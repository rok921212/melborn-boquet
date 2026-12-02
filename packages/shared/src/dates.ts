/** Helpers for calendar dates as "YYYY-MM-DD" strings (no time zone; business-local dates). */

export const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseYmd(ymd: string): Date {
  return new Date(`${ymd}T00:00:00Z`);
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 1 = Monday … 7 = Sunday */
export function isoWeekday(ymd: string): number {
  const day = parseYmd(ymd).getUTCDay();
  return day === 0 ? 7 : day;
}

export function daysBetweenYmd(from: string, to: string): number {
  return Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 86_400_000);
}

/** Store a business-local date in a Postgres DATE column. */
export function ymdToDbDate(ymd: string): Date {
  return parseYmd(ymd);
}

export function dbDateToYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}
