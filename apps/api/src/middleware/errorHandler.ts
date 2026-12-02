import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import type { ApiErrorBody } from "@bloom/shared";
import { HttpError } from "../lib/errors.js";
import { captureError } from "../lib/sentry.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  const body: ApiErrorBody = { error: { code: "NOT_FOUND", message: "Route not found" } };
  res.status(404).json(body);
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let status = 500;
  let body: ApiErrorBody = { error: { code: "INTERNAL", message: "Something went wrong" } };

  if (err instanceof HttpError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err instanceof ZodError) {
    status = 400;
    body = { error: { code: "VALIDATION", message: "Invalid request", details: err.issues } };
  } else if (err?.type === "entity.parse.failed") {
    status = 400;
    body = { error: { code: "BAD_JSON", message: "Malformed JSON body" } };
  } else if (err?.type === "entity.too.large") {
    status = 413;
    body = { error: { code: "TOO_LARGE", message: "Request body is too large" } };
  }

  if (status >= 500) {
    // pino-http logs the request line with this error's message, code and stack.
    res.err = err instanceof Error ? err : new Error(String(err));
    captureError(err, { method: req.method, path: req.path });
  } else {
    res.locals.errorCode = body.error.code;
    res.locals.errorMessage = body.error.message;
  }
  res.status(status).json(body);
};
