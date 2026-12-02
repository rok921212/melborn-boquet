import { Router } from "express";
import { addDaysYmd, dbDateToYmd, isoWeekday, ymdToDbDate, type AdminStatsDto } from "@bloom/shared";
import { prisma } from "../../lib/prisma.js";
import { businessNow } from "../../lib/time.js";
import { SLOT_HOLDING_STATUSES } from "../../services/delivery.js";

export const adminStatsRouter = Router();

/** Orders that were paid (refunds are subtracted from revenue). */
export const PAID_LIKE = ["PAID", "IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED", "REFUNDED"] as const;

const DAYS = 30;

adminStatsRouter.get("/stats", async (_req, res) => {
  const { today } = businessNow();
  const tomorrow = addDaysYmd(today, 1);
  const firstDay = addDaysYmd(today, -(DAYS - 1));
  // 32 days back covers the earliest Melbourne day in range whatever the UTC offset.
  const since = new Date(Date.now() - (DAYS + 2) * 86_400_000);

  const [paid, slots, peaks, booked, flowers, needsAttention] = await Promise.all([
    prisma.order.findMany({
      where: { status: { in: [...PAID_LIKE] }, paidAt: { gte: since } },
      select: { paidAt: true, totalCents: true, refundedCents: true },
    }),
    prisma.deliverySlot.findMany({ where: { active: true }, orderBy: { startTime: "asc" } }),
    prisma.peakDay.findMany({ where: { date: { in: [ymdToDbDate(today), ymdToDbDate(tomorrow)] } } }),
    prisma.order.groupBy({
      by: ["deliveryDate", "deliverySlotId"],
      where: {
        deliveryDate: { in: [ymdToDbDate(today), ymdToDbDate(tomorrow)] },
        status: { in: [...SLOT_HOLDING_STATUSES] },
      },
      _count: { _all: true },
    }),
    prisma.flowerVariant.findMany({ where: { active: true }, include: { flowerType: true } }),
    prisma.order.count({ where: { needsAttention: true } }),
  ]);

  // Revenue per Melbourne calendar day.
  const byDay = new Map<string, number>();
  let ordersToday = 0;
  for (const o of paid) {
    const day = businessNow(o.paidAt!).today;
    if (day < firstDay) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + o.totalCents - o.refundedCents);
    if (day === today) ordersToday++;
  }
  const revenueByDay = Array.from({ length: DAYS }, (_, i) => {
    const date = addDaysYmd(firstDay, i);
    return { date, totalCents: byDay.get(date) ?? 0 };
  });
  const sumFrom = (from: string) => revenueByDay.filter((d) => d.date >= from).reduce((s, d) => s + d.totalCents, 0);

  const bookedMap = new Map(booked.map((b) => [`${dbDateToYmd(b.deliveryDate)}|${b.deliverySlotId}`, b._count._all]));
  const peakMap = new Map(peaks.map((p) => [dbDateToYmd(p.date), p.extraCapacity]));
  const slotLoad: AdminStatsDto["slotLoad"] = [];
  for (const date of [today, tomorrow]) {
    const weekday = isoWeekday(date);
    for (const s of slots) {
      const count = bookedMap.get(`${date}|${s.id}`) ?? 0;
      if (!s.weekdays.includes(weekday) && count === 0) continue;
      slotLoad.push({ date, slotId: s.id, label: s.label, count, capacity: s.capacity + (peakMap.get(date) ?? 0) });
    }
  }

  const lowStock = flowers
    .filter((f) => f.stock <= f.lowStockAt)
    .sort((a, b) => a.stock - b.stock)
    .map((f) => ({ id: f.id, name: `${f.flowerType.name} (${f.colourName})`, stock: f.stock, lowStockAt: f.lowStockAt }));

  const stats: AdminStatsDto = {
    today,
    ordersToday,
    revenue: { todayCents: sumFrom(today), last7Cents: sumFrom(addDaysYmd(today, -6)), last30Cents: sumFrom(firstDay) },
    revenueByDay,
    slotLoad,
    lowStock,
    needsAttention,
  };
  res.json(stats);
});
