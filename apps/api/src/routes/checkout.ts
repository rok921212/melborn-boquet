import { Router } from "express";
import { CheckoutRequestSchema } from "@bloom/shared";
import { parseBody } from "../middleware/validate.js";
import { strictLimiter } from "../middleware/rateLimit.js";
import { createCheckout } from "../services/orders.js";

export const checkoutRouter = Router();

/** Creates a PENDING_PAYMENT order (+ PaymentIntent when Stripe is configured). */
checkoutRouter.post("/checkout", strictLimiter, async (req, res) => {
  const body = parseBody(CheckoutRequestSchema, req);
  const result = await createCheckout(body, req.user?.id);
  res.status(201).json(result);
});
