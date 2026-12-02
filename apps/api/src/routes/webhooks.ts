import express, { Router } from "express";
import Stripe from "stripe";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { sendEmail } from "../lib/email.js";
import { disputeAlertEmail } from "../emails/templates.js";
import { businessInfo, shopAlertEmail } from "../services/settings.js";
import { applyStripeRefund, markOrderPaid, recordPaymentFailed } from "../services/orders.js";

export const webhooksRouter = Router();

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

async function onPaymentSucceeded(pi: Stripe.PaymentIntent) {
  const orderId = pi.metadata?.orderId;
  const order = orderId ? await prisma.order.findUnique({ where: { id: orderId } }) : null;
  if (!order) {
    logger.warn({ paymentIntent: pi.id, orderId }, "payment_intent.succeeded for unknown order");
    return;
  }
  await markOrderPaid(order.id, pi.id);
  if (pi.amount_received !== order.totalCents || pi.currency !== "aud") {
    logger.error({ orderId: order.id, amount: pi.amount_received, currency: pi.currency }, "Paid amount does not match order");
    await prisma.order.update({ where: { id: order.id }, data: { needsAttention: true } });
    await prisma.orderEvent.create({
      data: {
        orderId: order.id,
        type: "NOTE",
        data: { note: `Stripe amount ${pi.amount_received} ${pi.currency} does not match order total ${order.totalCents}` },
      },
    });
  }
}

async function onPaymentFailed(pi: Stripe.PaymentIntent) {
  const orderId = pi.metadata?.orderId;
  if (!orderId || !(await prisma.order.count({ where: { id: orderId } }))) return;
  await recordPaymentFailed(orderId, pi.last_payment_error?.message ?? pi.last_payment_error?.code);
}

async function onChargeRefunded(charge: Stripe.Charge) {
  const piId = idOf(charge.payment_intent);
  if (piId) await applyStripeRefund(piId, charge.amount_refunded);
}

async function onDisputeCreated(dispute: Stripe.Dispute) {
  const piId = idOf(dispute.payment_intent);
  const order = piId ? await prisma.order.findUnique({ where: { stripePaymentIntentId: piId } }) : null;
  if (order) {
    await prisma.$transaction([
      prisma.order.update({ where: { id: order.id }, data: { needsAttention: true } }),
      prisma.orderEvent.create({
        data: {
          orderId: order.id,
          type: "DISPUTE",
          data: { disputeId: dispute.id, amountCents: dispute.amount, reason: dispute.reason },
        },
      }),
    ]);
  } else {
    logger.warn({ dispute: dispute.id, paymentIntent: piId }, "Dispute for unknown order");
  }
  const [to, biz] = await Promise.all([shopAlertEmail(), businessInfo()]);
  if (to) await sendEmail(disputeAlertEmail(to, order?.orderNumber ?? null, dispute.amount, dispute.reason, biz));
}

async function handleEvent(event: Stripe.Event) {
  switch (event.type) {
    case "payment_intent.succeeded":
      return onPaymentSucceeded(event.data.object);
    case "payment_intent.payment_failed":
      return onPaymentFailed(event.data.object);
    case "charge.refunded":
      return onChargeRefunded(event.data.object);
    case "charge.dispute.created":
      return onDisputeCreated(event.data.object);
    default:
      logger.debug({ type: event.type }, "Ignoring Stripe event");
  }
}

/**
 * Stripe webhook. Mounted before express.json() so the raw body reaches the signature check.
 * Idempotent: each event id is recorded after it is processed and skipped on replays.
 * A processing failure returns 500 so Stripe retries later.
 */
webhooksRouter.post("/webhooks/stripe", express.raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new HttpError(503, "WEBHOOKS_DISABLED", "Stripe webhooks are not configured");

  const signature = req.get("stripe-signature");
  if (!signature || !Buffer.isBuffer(req.body)) throw new HttpError(400, "BAD_SIGNATURE", "Missing Stripe signature");
  let event: Stripe.Event;
  try {
    // Static helper: verifying a signature needs only the webhook secret, not an API key.
    event = Stripe.webhooks.constructEvent(req.body, signature, secret);
  } catch {
    throw new HttpError(400, "BAD_SIGNATURE", "Invalid Stripe signature");
  }

  if (await prisma.stripeEvent.findUnique({ where: { id: event.id } })) {
    res.json({ received: true, duplicate: true });
    return;
  }

  await handleEvent(event); // throws → errorHandler → 500, Stripe retries
  await prisma.stripeEvent.createMany({ data: [{ id: event.id, type: event.type }], skipDuplicates: true });
  res.json({ received: true });
});
