import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "./env.js";

export const prisma = new PrismaClient({
  // Keep pooled connections alive: re-opening a TLS connection to a remote DB (Neon) costs seconds.
  adapter: new PrismaPg({
    connectionString: env.DATABASE_URL,
    idleTimeoutMillis: 300_000,
    keepAlive: true,
  }),
});
