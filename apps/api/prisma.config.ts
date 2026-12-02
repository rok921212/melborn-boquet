import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Migrations need a direct (non-pooled) connection on Neon: PgBouncer's transaction mode breaks
    // Prisma Migrate. The app itself uses the pooled DATABASE_URL (src/lib/prisma.ts).
    // Fallback lets `prisma generate` run in CI/installs without a database.
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "postgresql://localhost:5432/placeholder",
  },
});
