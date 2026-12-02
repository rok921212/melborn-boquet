import { addDaysYmd, daysBetweenYmd, isoWeekday } from "./dates";

export interface SlotRule {
  id: string;
  label: string;
  startTime: string; // "09:00" business-local
  endTime: string;
  capacity: number;
  weekdays: number[]; // 1=Mon … 7=Sun
}

export interface PeakRule {
  extraCapacity: number; // added to every slot's capacity that day
  surchargeCents: number; // added to the delivery fee that day
}

export interface AvailabilityInput {
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
  today: string; // business-local "today"
  nowTime: string; // business-local "HH:mm"
  sameDayCutoff: string; // "HH:mm"
  maxDaysAhead: number;
  slots: SlotRule[];
  blackouts: Set<string>;
  peaks: Map<string, PeakRule>;
  /** Orders holding capacity, keyed `${date}|${slotId}` */
  booked: Map<string, number>;
}

export interface AvailableSlot {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  remaining: number;
}

export interface AvailableDay {
  date: string;
  surchargeCents: number;
  slots: AvailableSlot[];
}

/** Lists dates and slots a customer may choose. Pure: all inputs are passed in. */
export function computeAvailability(input: AvailabilityInput): AvailableDay[] {
  const days: AvailableDay[] = [];
  const last = addDaysYmd(input.today, input.maxDaysAhead);
  let date = input.from < input.today ? input.today : input.from;
  const end = input.to > last ? last : input.to;

  for (; date <= end; date = addDaysYmd(date, 1)) {
    const day = slotsForDate(date, input);
    if (day.slots.length) days.push(day);
  }
  return days;
}

/** Slots still open on one date (empty when the date itself is not deliverable). */
export function slotsForDate(date: string, input: Omit<AvailabilityInput, "from" | "to">): AvailableDay {
  const peak = input.peaks.get(date);
  const day: AvailableDay = { date, surchargeCents: peak?.surchargeCents ?? 0, slots: [] };
  const ahead = daysBetweenYmd(input.today, date);
  if (ahead < 0 || ahead > input.maxDaysAhead || input.blackouts.has(date)) return day;

  const isToday = ahead === 0;
  if (isToday && input.nowTime >= input.sameDayCutoff) return day;

  const weekday = isoWeekday(date);
  for (const s of input.slots) {
    if (!s.weekdays.includes(weekday)) continue;
    if (isToday && input.nowTime >= s.startTime) continue;
    const capacity = s.capacity + (peak?.extraCapacity ?? 0);
    const remaining = capacity - (input.booked.get(`${date}|${s.id}`) ?? 0);
    if (remaining <= 0) continue;
    day.slots.push({ id: s.id, label: s.label, startTime: s.startTime, endTime: s.endTime, remaining });
  }
  return day;
}
