import { env } from "../lib/env.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { businessNow } from "../lib/time.js";
import { addDaysYmd, ymdToDbDate } from "@bloom/shared";
import { sendEmail } from "../lib/email.js";
import { captureError } from "../lib/sentry.js";
import { lowStockEmail } from "../emails/templates.js";
import { cancelExpiredOrders } from "../services/orders.js";
import { businessInfo, getSettings, shopAlertEmail } from "../services/settings.js";

const MINUTE = 60_000;
const LOW_STOCK_SEND_FROM = "07:00"; // Melbourne time

/** Cancels unpaid orders past their 2-hour hold so the delivery slot is released. */
export async function runExpiredOrdersJob(): Promise<number> {
  const n = await cancelExpiredOrders();
  if (n) logger.info({ cancelled: n }, "Cancelled expired unpaid orders");
  return n;
}

/** Once a day (after 7am Melbourne time) emails the shop a list of low-stock flowers. */
export async function runLowStockJob(now = new Date()): Promise<boolean> {
  const { today, time } = businessNow(now);
  if (time < LOW_STOCK_SEND_FROM) return false;
  const settings = await getSettings();
  if (settings.lowStockSummaryOn === today) return false;

  // Claim today's run first so two API instances don't both send it.
  const claimed = await prisma.shopSettings.updateMany({
    where: { id: 1, OR: [{ lowStockSummaryOn: null }, { lowStockSummaryOn: { not: today } }] },
    data: { lowStockSummaryOn: today },
  });
  if (!claimed.count) return false;

  const flowers = await prisma.flowerVariant.findMany({
    where: { active: true },
    include: { flowerType: { select: { name: true } } },
    orderBy: { stock: "asc" },
  });
  const low = flowers.filter((f) => f.stock <= f.lowStockAt);
  const to = await shopAlertEmail();
  if (!low.length || !to) return false;

  const rows = low.map((f) => ({ name: `${f.flowerType.name} (${f.colourName})`, stock: f.stock, lowStockAt: f.lowStockAt }));
  await sendEmail(lowStockEmail(to, rows, await businessInfo()));
  logger.info({ count: rows.length }, "Sent low-stock summary");
  return true;
}

/**
 * Privacy: exact drop-off pins are personal information. Once an order is finished
 * (DELIVERED / CANCELLED / REFUNDED) and its delivery date is more than PIN_RETENTION_DAYS ago,
 * the coordinates are removed. The typed address and suburb stay for the order record.
 */
export async function runPinRetentionJob(now = new Date()): Promise<number> {
  const cutoff = ymdToDbDate(addDaysYmd(businessNow(now).today, -env.PIN_RETENTION_DAYS));
  const { count } = await prisma.order.updateMany({
    where: {
      status: { in: ["DELIVERED", "CANCELLED", "REFUNDED"] },
      deliveryDate: { lt: cutoff },
      OR: [{ deliveryLat: { not: null } }, { deliveryLng: { not: null } }],
    },
    data: { deliveryLat: null, deliveryLng: null },
  });
  logger.info({ cleared: count, retentionDays: env.PIN_RETENTION_DAYS }, "Pin retention job: cleared old drop-off pins");
  return count;
}

function every(ms: number, name: string, fn: () => Promise<unknown>) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (err) {
      logger.error({ err, job: name }, "Background job failed");
      captureError(err, { job: name });
    } finally {
      running = false;
    }
  };
  setTimeout(() => void tick(), 5_000).unref();
  setInterval(() => void tick(), ms).unref();
}

let started = false;

/** Starts in-process background jobs. Off when RUN_JOBS=false and always off in tests. */
export function startJobs(): void {
  if (started || env.RUN_JOBS !== "true" || env.NODE_ENV === "test") return;
  started = true;
  every(10 * MINUTE, "cancel-expired-orders", runExpiredOrdersJob);
  every(60 * MINUTE, "low-stock-summary", runLowStockJob);
  every(24 * 60 * MINUTE, "pin-retention", runPinRetentionJob);
  logger.info("Background jobs started");
}
