import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { parseQuery } from "../../middleware/validate.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { PAID_LIKE } from "./stats.js";

export const adminCustomersRouter = Router();

interface CustomerRow {
  userId: string | null;
  email: string;
  name: string | null;
  orderCount: number;
  totalSpentCents: number;
  hasAccount: boolean;
  lastOrderAt: string | null;
}

const LIMIT = 500;

/** Customers = buyers of paid orders (grouped by email), plus registered customers with no orders yet. */
adminCustomersRouter.get("/customers", async (req, res) => {
  const { q } = parseQuery(z.object({ q: z.string().trim().max(200).optional() }), req);
  const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;

  const orderWhere: Prisma.OrderWhereInput = {
    status: { in: [...PAID_LIKE] },
    ...(contains ? { OR: [{ buyerEmail: contains }, { buyerName: contains }] } : {}),
  };

  const [groups, latestNames, users] = await Promise.all([
    prisma.order.groupBy({
      by: ["buyerEmail"],
      where: orderWhere,
      _count: { _all: true },
      _sum: { totalCents: true, refundedCents: true },
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: "desc" } },
      take: LIMIT,
    }),
    prisma.order.findMany({
      where: orderWhere,
      distinct: ["buyerEmail"],
      orderBy: [{ buyerEmail: "asc" }, { createdAt: "desc" }],
      select: { buyerEmail: true, buyerName: true },
    }),
    prisma.user.findMany({
      where: { role: "CUSTOMER", ...(contains ? { OR: [{ email: contains }, { name: contains }] } : {}) },
      select: { id: true, email: true, name: true },
      take: LIMIT * 2,
    }),
  ]);

  const nameByEmail = new Map(latestNames.map((o) => [o.buyerEmail.toLowerCase(), o.buyerName]));
  const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  // Users who placed orders but don't match the name filter still need joining.
  const missing = groups.map((g) => g.buyerEmail.toLowerCase()).filter((e) => !userByEmail.has(e));
  if (missing.length) {
    const more = await prisma.user.findMany({
      where: { email: { in: missing } },
      select: { id: true, email: true, name: true },
    });
    for (const u of more) userByEmail.set(u.email.toLowerCase(), u);
  }

  const seen = new Set<string>();
  const customers: CustomerRow[] = groups.map((g) => {
    const email = g.buyerEmail.toLowerCase();
    seen.add(email);
    const user = userByEmail.get(email);
    return {
      userId: user?.id ?? null,
      email,
      name: user?.name ?? nameByEmail.get(email) ?? null,
      orderCount: g._count._all,
      totalSpentCents: (g._sum.totalCents ?? 0) - (g._sum.refundedCents ?? 0),
      hasAccount: !!user,
      lastOrderAt: g._max.createdAt?.toISOString() ?? null,
    };
  });
  for (const u of users) {
    const email = u.email.toLowerCase();
    if (seen.has(email) || customers.length >= LIMIT) continue;
    seen.add(email);
    customers.push({
      userId: u.id,
      email,
      name: u.name,
      orderCount: 0,
      totalSpentCents: 0,
      hasAccount: true,
      lastOrderAt: null,
    });
  }

  res.json({ customers });
});
