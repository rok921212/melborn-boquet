import { pino } from "pino";
import { env } from "./env.js";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.NODE_ENV === "production" ? "info" : "debug",
  redact: ["req.headers.cookie", "req.headers.authorization", "*.password", "*.passwordHash"],
  ...(env.NODE_ENV === "development"
    ? { transport: { target: "pino-pretty", options: { colorize: true, ignore: "pid,hostname,responseTime" } } }
    : {}),
});
