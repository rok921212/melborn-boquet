import { Router } from "express";
import { z } from "zod";
import { lookupLimiter } from "../middleware/rateLimit.js";
import { loadOrderDto } from "../services/orders.js";
import { notFound } from "../lib/errors.js";

export const ordersRouter = Router();

export const AccessTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);

/** Guest-safe tracking: anyone holding the unguessable token can see the order (no event log). */
ordersRouter.get("/orders/track/:accessToken", lookupLimiter, async (req, res) => {
  const parsed = AccessTokenSchema.safeParse(req.params.accessToken);
  if (!parsed.success) throw notFound("Order");
  const order = await loadOrderDto({ accessToken: parsed.data });
  if (!order) throw notFound("Order");
  res.json({ order });
});
