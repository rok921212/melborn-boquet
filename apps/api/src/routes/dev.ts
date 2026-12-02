import { Router } from "express";
import { devPaymentsEnabled } from "../lib/env.js";
import { notFound } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { loadOrderDto, markOrderPaid } from "../services/orders.js";
import { AccessTokenSchema } from "./orders.js";

export const devRouter = Router();

/**
 * Dev payment mode only (no Stripe key, not production): simulates a successful payment.
 * Responds 404 otherwise, as if the route did not exist.
 */
devRouter.post("/dev/orders/:accessToken/pay", async (req, res) => {
  if (!devPaymentsEnabled()) throw notFound("Route");
  const token = AccessTokenSchema.safeParse(req.params.accessToken);
  if (!token.success) throw notFound("Order");
  const order = await prisma.order.findUnique({ where: { accessToken: token.data }, select: { id: true } });
  if (!order) throw notFound("Order");
  await markOrderPaid(order.id);
  res.json({ order: await loadOrderDto({ id: order.id }) });
});
