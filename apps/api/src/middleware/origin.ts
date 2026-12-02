import type { RequestHandler } from "express";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence alongside SameSite=Lax cookies: state-changing requests that come from a
 * browser must come from the web origin. (Browsers always send Origin on cross-origin POSTs.)
 */
export const checkOrigin: RequestHandler = (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.get("origin");
  if (origin && origin !== env.WEB_ORIGIN) {
    return next(new HttpError(403, "BAD_ORIGIN", "Request origin not allowed"));
  }
  next();
};
