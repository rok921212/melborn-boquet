import type { IncomingMessage, ServerResponse } from "node:http";
import { pinoHttp } from "pino-http";
import { pino } from "pino";
import { env } from "./env.js";
import { logger } from "./logger.js";

type Req = IncomingMessage & { originalUrl?: string };
type Res = ServerResponse & { locals?: { errorCode?: string; errorMessage?: string } };

const url = (req: Req) => req.originalUrl ?? req.url;

/**
 * One short line per request ("GET /v1/products 200 42ms"); 4xx → warn with the API error code,
 * 5xx → error with the full stack (errorHandler sets res.err).
 */
export const httpLogger = pinoHttp<Req, Res>({
  logger,
  autoLogging: env.NODE_ENV !== "test",
  customLogLevel: (_req, res, err) =>
    err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
  customSuccessMessage: (req, res, ms) => {
    const base = `${req.method} ${url(req)} ${res.statusCode} ${Math.round(ms)}ms`;
    const l = res.locals;
    return l?.errorCode ? `${base} – ${l.errorCode}: ${l.errorMessage}` : base;
  },
  customErrorMessage: (req, res, err) => `${req.method} ${url(req)} ${res.statusCode} – ${err.message}`,
  // Drop the request/response objects from the log line; keep errors in full (message, code, stack).
  serializers: {
    req: () => undefined,
    res: () => undefined,
    err: pino.stdSerializers.err,
  },
});
