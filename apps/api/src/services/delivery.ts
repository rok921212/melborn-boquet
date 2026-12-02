import {
  addDaysYmd,
  computeAvailability,
  dbDateToYmd,
  slotsForDate,
  ymdToDbDate,
  type AvailabilityDto,
  type AvailabilityInput,
  type AvailableDay,
  type DeliveryCheckDto,
} from "@bloom/shared";
import { prisma } from "../lib/prisma.js";
import { businessNow } from "../lib/time.js";
import type { Prisma } from "../generated/prisma/client.js";

type Db = Prisma.TransactionClient | typeof prisma;

/** Orders in these states hold a slot (PENDING_PAYMENT until the cleanup job cancels it). */
export const SLOT_HOLDING_STATUSES = ["PENDING_PAYMENT", "PAID", "IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

export async function findZone(postcode: string, db: Db = prisma) {
  return db.deliveryZone.findFirst({
    where: { active: true, postcodes: { has: postcode } },
    orderBy: { feeCents: "asc" },
  });
}

export async function checkPostcode(postcode: string): Promise<DeliveryCheckDto> {
  const zone = await findZone(postcode);
  if (!zone) return { delivers: false, postcode };
  return { delivers: true, postcode, zoneName: zone.name, feeCents: zone.feeCents };
}

async function availabilityContext(from: string, to: string, db: Db): Promise<Omit<AvailabilityInput, "from" | "to">> {
  const now = businessNow();
  const range = { gte: ymdToDbDate(from), lte: ymdToDbDate(to) };
  // Sequential on purpose: `db` may be a transaction client, which can't run queries in parallel.
  const settings = await db.shopSettings.findUnique({ where: { id: 1 } });
  const slots = await db.deliverySlot.findMany({ where: { active: true }, orderBy: { startTime: "asc" } });
  const blackouts = await db.blackoutDate.findMany({ where: { date: range } });
  const peaks = await db.peakDay.findMany({ where: { date: range } });
  const booked = await db.order.groupBy({
    by: ["deliveryDate", "deliverySlotId"],
    where: { deliveryDate: range, status: { in: [...SLOT_HOLDING_STATUSES] } },
    _count: { _all: true },
  });
  return {
    today: now.today,
    nowTime: now.time,
    sameDayCutoff: settings?.sameDayCutoff ?? "13:00",
    maxDaysAhead: settings?.maxDaysAhead ?? 30,
    slots,
    blackouts: new Set(blackouts.map((b) => dbDateToYmd(b.date))),
    peaks: new Map(peaks.map((p) => [dbDateToYmd(p.date), p])),
    booked: new Map(booked.map((b) => [`${dbDateToYmd(b.deliveryDate)}|${b.deliverySlotId}`, b._count._all])),
  };
}

export async function getAvailability(postcode: string, from?: string, to?: string): Promise<AvailabilityDto> {
  const zone = await findZone(postcode);
  if (!zone) return { postcode, delivers: false, days: [] };
  const start = from ?? businessNow().today;
  const end = to ?? addDaysYmd(start, 13);
  const ctx = await availabilityContext(start, end, prisma);
  return { postcode, delivers: true, feeCents: zone.feeCents, days: computeAvailability({ ...ctx, from: start, to: end }) };
}

/** Slots open on one date. Call inside the checkout transaction after taking the slot lock. */
export async function availabilityForDate(date: string, db: Db): Promise<AvailableDay> {
  const ctx = await availabilityContext(date, date, db);
  return slotsForDate(date, ctx);
}
