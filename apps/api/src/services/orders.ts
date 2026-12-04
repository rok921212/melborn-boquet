import {
  dbDateToYmd,
  DesignSchema,
  distanceMetres,
  MAX_PIN_DRIFT_METRES,
  ymdToDbDate,
  type CheckoutRequest,
  type CheckoutResponseDto,
  type OrderDto,
  type OrderStatus,
} from "@bloom/shared";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env, devPaymentsEnabled } from "../lib/env.js";
import { HttpError, notFound } from "../lib/errors.js";
import { randomToken } from "../lib/crypto.js";
import { getStripe } from "../lib/stripe.js";
import { logger } from "../lib/logger.js";
import { sendEmail } from "../lib/email.js";
import {
  newOrderAlertEmail,
  orderConfirmationEmail,
  refundEmail,
  statusEmail,
  type EmailOrder,
} from "../emails/templates.js";
import { businessInfo, shopAlertEmail } from "./settings.js";
import { availabilityForDate } from "./delivery.js";
import { buildQuote } from "./cart.js";
import { resolveZone, type ZoneResolution } from "./geo.js";
import { geocodePlace } from "./geocoder.js";
import { revalidateWebCache, type CacheTag } from "../lib/revalidate.js";
import type { Prisma } from "../generated/prisma/client.js";

/** Pending orders older than this are cancelled and release their slot. */
export const PENDING_TTL_MS = 2 * 60 * 60 * 1000;

export const orderInclude = {
  items: true,
  deliverySlot: { select: { id: true, label: true } },
} as const;
type OrderWithItems = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type OrderWithEvents = Prisma.OrderGetPayload<{ include: typeof orderInclude & { events: true } }>;

/** Shape stored in OrderItem.dataSnapshot for custom designs (see services/cart.ts). */
const DesignSnapshotSchema = z.object({
  design: DesignSchema,
  templateName: z.string().optional(),
  flowerNames: z.record(z.string(), z.string()).default({}),
});

function parseSnapshot(json: unknown) {
  const r = DesignSnapshotSchema.safeParse(json);
  return r.success ? r.data : null;
}

// ---------------------------------------------------------------- DTOs

export function toOrderDto(o: OrderWithItems | OrderWithEvents, thumbnails = new Map<string, string | null>()): OrderDto {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    accessToken: o.accessToken,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    buyerName: o.buyerName,
    buyerEmail: o.buyerEmail,
    buyerPhone: o.buyerPhone,
    recipientName: o.recipientName,
    recipientPhone: o.recipientPhone,
    addressLine1: o.addressLine1,
    addressLine2: o.addressLine2,
    suburb: o.suburb,
    postcode: o.postcode,
    deliveryNotes: o.deliveryNotes,
    deliveryDate: dbDateToYmd(o.deliveryDate),
    deliverySlot: o.deliverySlot,
    cardMessage: o.cardMessage,
    subtotalCents: o.subtotalCents,
    deliveryFeeCents: o.deliveryFeeCents,
    discountCents: o.discountCents,
    totalCents: o.totalCents,
    gstCents: o.gstCents,
    refundedCents: o.refundedCents,
    couponCode: o.couponCode,
    needsAttention: o.needsAttention,
    deliveryLat: o.deliveryLat,
    deliveryLng: o.deliveryLng,
    pinAdjusted: o.pinAdjusted,
    pinDriftMetres: o.pinDriftMetres,
    zoneId: o.zoneId,
    items: o.items.map((i) => {
      const snap = i.type === "CUSTOM_DESIGN" ? parseSnapshot(i.dataSnapshot) : null;
      return {
        id: i.id,
        type: i.type,
        name: i.nameSnapshot,
        unitPriceCents: i.unitPriceCents,
        quantity: i.quantity,
        designId: i.designId,
        thumbnailUrl: i.designId ? (thumbnails.get(i.designId) ?? null) : null,
        design: snap?.design ?? null,
        slotList: snap?.design.placements.map((p) => ({
          slotId: p.slotId,
          flower: snap.flowerNames[p.flowerVariantId] ?? p.flowerVariantId,
        })),
      };
    }),
    events:
      "events" in o
        ? o.events.map((e) => ({ id: e.id, type: e.type, data: e.data, createdAt: e.createdAt.toISOString() }))
        : undefined,
  };
}

/** Batch-loads design thumbnails and maps orders to DTOs. */
export async function toOrderDtos(orders: (OrderWithItems | OrderWithEvents)[]): Promise<OrderDto[]> {
  const ids = [...new Set(orders.flatMap((o) => o.items.flatMap((i) => (i.designId ? [i.designId] : []))))];
  const designs = ids.length
    ? await prisma.design.findMany({ where: { id: { in: ids } }, select: { id: true, thumbnailUrl: true } })
    : [];
  const thumbs = new Map(designs.map((d) => [d.id, d.thumbnailUrl]));
  return orders.map((o) => toOrderDto(o, thumbs));
}

export async function loadOrderDto(
  where: Prisma.OrderWhereUniqueInput,
  opts: { events?: boolean } = {},
): Promise<OrderDto | null> {
  const o = await prisma.order.findUnique({
    where,
    include: { ...orderInclude, ...(opts.events ? { events: { orderBy: { createdAt: "asc" as const } } } : {}) },
  });
  if (!o) return null;
  const [dto] = await toOrderDtos([o]);
  return dto!;
}

async function emailOrder(orderId: string): Promise<EmailOrder | null> {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!o) return null;
  const [dto] = await toOrderDtos([o]);
  return {
    ...o,
    deliveryDate: dbDateToYmd(o.deliveryDate),
    slotLabel: o.deliverySlot.label,
    items: dto!.items.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      thumbnailUrl: i.thumbnailUrl,
    })),
  };
}

// ---------------------------------------------------------------- Checkout

/** Pin moves under this are GPS/rounding noise, not a customer adjustment. */
const PIN_ADJUSTED_MIN_METRES = 3;

export interface CheckoutPin extends ZoneResolution {
  lat: number;
  lng: number;
  /** Set only when the server could re-geocode geocodePlaceId. */
  geocodePlaceId: string | null;
  driftMetres: number | null;
}

/**
 * Validates the optional drop-off pin. The drift is recomputed from a server-side geocode of
 * geocodePlaceId; any client-sent drift or fee is ignored. Returns null when no pin was sent.
 */
export async function resolveCheckoutPin(input: CheckoutRequest): Promise<CheckoutPin | null> {
  if (input.deliveryLat === undefined || input.deliveryLng === undefined) return null;
  const lat = input.deliveryLat;
  const lng = input.deliveryLng;

  let geocodePlaceId: string | null = null;
  let driftMetres: number | null = null;
  if (input.geocodePlaceId) {
    const anchor = await geocodePlace(input.geocodePlaceId).catch((err: unknown) => {
      logger.warn({ err: (err as Error).message }, "Checkout re-geocode failed; pin drift unknown");
      return null;
    });
    if (anchor) {
      geocodePlaceId = anchor.placeId;
      driftMetres = Math.round(distanceMetres(anchor, { lat, lng }));
    }
  }

  const resolution = await resolveZone({ lat, lng, postcode: input.recipient.postcode });
  if (!resolution.zone) {
    throw new HttpError(409, "OUTSIDE_DELIVERY_AREA", "Sorry, that drop-off spot is outside our delivery area.");
  }
  if (driftMetres !== null && driftMetres > MAX_PIN_DRIFT_METRES && !input.deliveryNotes) {
    throw new HttpError(
      409,
      "PIN_NOTE_REQUIRED",
      "The pin is quite far from the address. Please add a delivery note so the driver knows where to go.",
      { driftMetres },
    );
  }
  return { ...resolution, lat, lng, geocodePlaceId, driftMetres };
}

/**
 * Creates a PENDING_PAYMENT order and (when Stripe is configured) a PaymentIntent.
 * Price, stock, coupon and slot capacity are all re-checked here; the browser's numbers are ignored.
 */
export async function createCheckout(input: CheckoutRequest, userId?: string): Promise<CheckoutResponseDto> {
  const stripe = getStripe();
  if (!stripe && !devPaymentsEnabled()) {
    throw new HttpError(503, "PAYMENTS_UNAVAILABLE", "Payments are not available right now");
  }

  // Outside the transaction: may call the geocoding provider.
  const pin = await resolveCheckoutPin(input);

  const order = await prisma.$transaction(
    async (tx) => {
      // Serialise checkouts for the same date+slot so capacity can't be oversold.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${input.deliveryDate}|${input.deliverySlotId}`}))`;

      const day = await availabilityForDate(input.deliveryDate, tx);
      if (!day.slots.some((s) => s.id === input.deliverySlotId)) {
        throw new HttpError(409, "SLOT_UNAVAILABLE", "That delivery time is no longer available. Please pick another.");
      }

      const quote = await buildQuote(
        {
          items: input.items,
          postcode: input.recipient.postcode,
          couponCode: input.couponCode,
          peakSurchargeCents: day.surchargeCents,
          ...(pin ? { zoneOverride: pin.zone } : {}),
        },
        tx,
      );
      if (quote.issues.length) {
        throw new HttpError(409, "CART_INVALID", quote.issues[0]!, { issues: quote.issues });
      }
      if (input.couponCode && !quote.couponCodeApplied) {
        throw new HttpError(409, "COUPON_INVALID", quote.coupon?.message ?? "That code isn't valid");
      }
      if (quote.totalCents < 50) throw new HttpError(400, "TOTAL_TOO_LOW", "Order total is too low");

      const created = await tx.order.create({
        data: {
          accessToken: randomToken(24),
          userId: userId ?? null,
          buyerName: input.buyer.name,
          buyerEmail: input.buyer.email,
          buyerPhone: input.buyer.phone,
          recipientName: input.recipient.name,
          recipientPhone: input.recipient.phone,
          addressLine1: input.recipient.line1,
          addressLine2: input.recipient.line2 || null,
          suburb: input.recipient.suburb,
          postcode: input.recipient.postcode,
          deliveryNotes: input.deliveryNotes || null,
          deliveryDate: ymdToDbDate(input.deliveryDate),
          deliverySlotId: input.deliverySlotId,
          cardMessage: input.cardMessage || null,
          subtotalCents: quote.subtotalCents,
          deliveryFeeCents: quote.deliveryFeeCents,
          peakSurchargeCents: day.surchargeCents,
          deliveryZoneName: quote.zoneName ?? null,
          zoneId: quote.zoneId ?? null,
          ...(pin
            ? {
                deliveryLat: pin.lat,
                deliveryLng: pin.lng,
                geocodePlaceId: pin.geocodePlaceId,
                pinDriftMetres: pin.driftMetres,
                pinAdjusted: (pin.driftMetres ?? 0) > PIN_ADJUSTED_MIN_METRES,
              }
            : {}),
          discountCents: quote.discountCents,
          totalCents: quote.totalCents,
          gstCents: quote.gstCents,
          couponCode: quote.couponCodeApplied,
          items: {
            create: quote.resolved.map((l) => ({
              type: l.type,
              productSizeId: l.productSizeId ?? null,
              designId: l.designId ?? null,
              addonId: l.addonId ?? null,
              nameSnapshot: l.name,
              dataSnapshot: l.dataSnapshot,
              unitPriceCents: l.unitPriceCents,
              quantity: l.quantity,
            })),
          },
          events: {
            create: [
              { type: "CREATED", data: { totalCents: quote.totalCents } },
              // Pin zone wins; tell the shop the typed postcode pointed somewhere else.
              ...(pin && pin.zone && pin.zone.id !== pin.postcodeZone?.id
                ? [
                    {
                      type: "ZONE_MISMATCH",
                      data: {
                        pinZoneId: pin.zone.id,
                        pinZoneName: pin.zone.name,
                        postcode: input.recipient.postcode,
                        postcodeZoneId: pin.postcodeZone?.id ?? null,
                        postcodeZoneName: pin.postcodeZone?.name ?? null,
                      },
                    },
                  ]
                : []),
            ],
          },
        },
      });
      return created;
    },
    { timeout: 20_000 },
  );

  let clientSecret: string | null = null;
  if (stripe) {
    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: order.totalCents,
          currency: "aud",
          automatic_payment_methods: { enabled: true },
          receipt_email: order.buyerEmail,
          description: `Order #${order.orderNumber}`,
          metadata: { orderId: order.id, orderNumber: String(order.orderNumber) },
        },
        { idempotencyKey: `order-${order.id}` },
      );
      await prisma.order.update({ where: { id: order.id }, data: { stripePaymentIntentId: pi.id } });
      clientSecret = pi.client_secret;
    } catch (err) {
      logger.error({ err, orderId: order.id }, "Failed to create PaymentIntent");
      await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      throw new HttpError(502, "PAYMENT_PROVIDER", "We couldn't start the payment. Please try again.");
    }
  }

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    accessToken: order.accessToken,
    totalCents: order.totalCents,
    clientSecret,
    devPayment: !stripe,
  };
}

// ---------------------------------------------------------------- Payment

const PAID_LIKE: OrderStatus[] = ["PAID", "IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED", "REFUNDED"];

/**
 * Marks an order PAID and decrements stock in one transaction. Idempotent: calling it again
 * (webhook retries, replays) does nothing. Only the Stripe webhook or dev payment mode call this.
 */
export async function markOrderPaid(orderId: string, paymentIntentId?: string): Promise<{ changed: boolean }> {
  const touched = new Set<CacheTag>();
  const result = await prisma.$transaction(async (tx) => {
    // Row lock so two concurrent webhook deliveries can't both decrement stock.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw notFound("Order");
    if (PAID_LIKE.includes(order.status)) return { changed: false };

    let negative = false;
    const flowerStems = new Map<string, number>();
    for (const item of order.items) {
      if (item.type === "CUSTOM_DESIGN") {
        const snap = parseSnapshot(item.dataSnapshot);
        for (const p of snap?.design.placements ?? []) {
          flowerStems.set(p.flowerVariantId, (flowerStems.get(p.flowerVariantId) ?? 0) + item.quantity);
        }
      } else if (item.type === "PRODUCT" && item.productSizeId) {
        const size = await tx.productSize.findUnique({ where: { id: item.productSizeId } });
        if (size && size.stock !== null) {
          const u = await tx.productSize.update({ where: { id: size.id }, data: { stock: { decrement: item.quantity } } });
          if (u.stock! < 0) negative = true;
          touched.add("products");
        }
      } else if (item.type === "ADDON" && item.addonId) {
        const addon = await tx.addon.findUnique({ where: { id: item.addonId } });
        if (addon && addon.stock !== null) {
          const u = await tx.addon.update({ where: { id: addon.id }, data: { stock: { decrement: item.quantity } } });
          if (u.stock! < 0) negative = true;
          touched.add("addons");
        }
      }
    }
    for (const [id, n] of flowerStems) {
      const u = await tx.flowerVariant.update({ where: { id }, data: { stock: { decrement: n } } }).catch(() => null);
      if (!u || u.stock < 0) negative = true;
    }
    if (order.couponCode) {
      await tx.coupon.updateMany({ where: { code: order.couponCode }, data: { uses: { increment: 1 } } });
    }

    // Paid after the cleanup job cancelled it: honour the payment but flag it (slot may be over capacity).
    const lateAfterCancel = order.status === "CANCELLED";
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: "PAID",
        paidAt: new Date(),
        needsAttention: order.needsAttention || negative || lateAfterCancel,
        ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: "STATUS_CHANGED",
        data: { from: order.status, to: "PAID", stockShort: negative, lateAfterCancel },
      },
    });
    return { changed: true };
  });

  if (result.changed) {
    // Public pages show "in stock" for product sizes and add-ons; expire them after a decrement.
    void revalidateWebCache([...touched]);
    const [o, biz, shop] = await Promise.all([emailOrder(orderId), businessInfo(), shopAlertEmail()]);
    if (o) {
      await sendEmail(orderConfirmationEmail(o, biz));
      if (shop) await sendEmail(newOrderAlertEmail(o, biz, shop, `${env.WEB_ORIGIN}/admin/orders/${orderId}`));
    }
  }
  return result;
}

export async function recordPaymentFailed(orderId: string, reason: string | undefined): Promise<void> {
  await prisma.orderEvent.create({ data: { orderId, type: "PAYMENT_FAILED", data: { reason: reason ?? null } } });
}

// ---------------------------------------------------------------- Status

export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ["CANCELLED"],
  PAID: ["IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  IN_PREPARATION: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "IN_PREPARATION"],
  DELIVERED: [],
  CANCELLED: [],
  REFUNDED: [],
};

/** Admin status change. PAID/REFUNDED are only set by payments and refunds. */
export async function changeOrderStatus(orderId: string, to: OrderStatus, actorId: string | null): Promise<void> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound("Order");
  if (order.status === to) return;
  if (!ALLOWED_TRANSITIONS[order.status].includes(to)) {
    throw new HttpError(409, "BAD_TRANSITION", `Can't change an order from ${order.status} to ${to}`);
  }
  await prisma.$transaction([
    prisma.order.update({ where: { id: orderId }, data: { status: to } }),
    prisma.orderEvent.create({ data: { orderId, type: "STATUS_CHANGED", data: { from: order.status, to }, actorId } }),
  ]);
  const [o, biz] = await Promise.all([emailOrder(orderId), businessInfo()]);
  const msg = o ? statusEmail(o, biz) : null;
  if (msg) await sendEmail(msg);
}

export async function addOrderNote(orderId: string, note: string, actorId: string | null): Promise<void> {
  const exists = await prisma.order.count({ where: { id: orderId } });
  if (!exists) throw notFound("Order");
  await prisma.orderEvent.create({ data: { orderId, type: "NOTE", data: { note }, actorId } });
}

// ---------------------------------------------------------------- Refunds

/** Full refund when amountCents is omitted. Partial refunds keep the current status. */
export async function refundOrder(orderId: string, amountCents: number | undefined, actorId: string | null) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound("Order");
  if (!PAID_LIKE.includes(order.status) && order.status !== "CANCELLED") {
    throw new HttpError(409, "NOT_PAID", "Only paid orders can be refunded");
  }
  if (order.status === "CANCELLED" && !order.paidAt) throw new HttpError(409, "NOT_PAID", "This order was never paid");
  const remaining = order.totalCents - order.refundedCents;
  const amount = amountCents ?? remaining;
  if (!Number.isInteger(amount) || amount < 1 || amount > remaining) {
    throw new HttpError(400, "BAD_AMOUNT", `Refund must be between 1 and ${remaining} cents`);
  }

  const stripe = getStripe();
  let refundId: string | null = null;
  if (stripe) {
    if (!order.stripePaymentIntentId) throw new HttpError(409, "NO_PAYMENT", "No Stripe payment on this order");
    const refund = await stripe.refunds.create(
      { payment_intent: order.stripePaymentIntentId, amount, metadata: { orderId } },
      { idempotencyKey: `refund-${orderId}-${order.refundedCents}-${amount}` },
    );
    refundId = refund.id;
  }

  const refundedCents = order.refundedCents + amount;
  const full = refundedCents >= order.totalCents;
  await prisma.$transaction([
    prisma.order.update({ where: { id: orderId }, data: { refundedCents, ...(full ? { status: "REFUNDED" } : {}) } }),
    prisma.orderEvent.create({ data: { orderId, type: "REFUNDED", data: { amountCents: amount, refundId, full }, actorId } }),
  ]);
  const [o, biz] = await Promise.all([emailOrder(orderId), businessInfo()]);
  if (o) await sendEmail(refundEmail(o, biz, amount));
  return { refundedCents, full };
}

/** From the charge.refunded webhook (covers refunds made in the Stripe Dashboard too). */
export async function applyStripeRefund(paymentIntentId: string, amountRefundedCents: number): Promise<void> {
  const order = await prisma.order.findUnique({ where: { stripePaymentIntentId: paymentIntentId } });
  if (!order) return;
  const delta = amountRefundedCents - order.refundedCents;
  if (delta <= 0) return; // already recorded (e.g. refund made from our admin)
  const full = amountRefundedCents >= order.totalCents;
  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id },
      data: { refundedCents: amountRefundedCents, ...(full ? { status: "REFUNDED" } : {}) },
    }),
    prisma.orderEvent.create({ data: { orderId: order.id, type: "REFUNDED", data: { amountCents: delta, full, source: "stripe" } } }),
  ]);
  const [o, biz] = await Promise.all([emailOrder(order.id), businessInfo()]);
  if (o) await sendEmail(refundEmail(o, biz, delta));
}

// ---------------------------------------------------------------- Cleanup

/** Cancels unpaid orders older than 2 hours so their delivery slot is released. */
export async function cancelExpiredOrders(now = new Date()): Promise<number> {
  const stale = await prisma.order.findMany({
    where: { status: "PENDING_PAYMENT", createdAt: { lt: new Date(now.getTime() - PENDING_TTL_MS) } },
    select: { id: true, stripePaymentIntentId: true },
    take: 200,
  });
  const stripe = getStripe();
  let cancelled = 0;
  for (const o of stale) {
    const { count } = await prisma.order.updateMany({
      where: { id: o.id, status: "PENDING_PAYMENT" },
      data: { status: "CANCELLED" },
    });
    if (!count) continue;
    cancelled++;
    await prisma.orderEvent.create({ data: { orderId: o.id, type: "STATUS_CHANGED", data: { from: "PENDING_PAYMENT", to: "CANCELLED", reason: "expired" } } });
    if (stripe && o.stripePaymentIntentId) {
      await stripe.paymentIntents.cancel(o.stripePaymentIntentId).catch((err: unknown) => {
        logger.warn({ err, orderId: o.id }, "Could not cancel PaymentIntent");
      });
    }
  }
  return cancelled;
}
