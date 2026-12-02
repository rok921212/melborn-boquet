import { Router } from "express";
import { z } from "zod";
import { ORDER_STATUSES, ymdToDbDate, type DeliveryPinDto, type OrderDto } from "@bloom/shared";
import { prisma } from "../../lib/prisma.js";
import { notFound } from "../../lib/errors.js";
import { businessNow } from "../../lib/time.js";
import { currentUser } from "../../middleware/auth.js";
import { parseBody, parseQuery } from "../../middleware/validate.js";
import {
  addOrderNote,
  changeOrderStatus,
  loadOrderDto,
  orderInclude,
  refundOrder,
  toOrderDtos,
} from "../../services/orders.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { IdParam, invalid, YmdSchema } from "./crud.js";

export const adminOrdersRouter = Router();

const StatusSchema = z.enum(ORDER_STATUSES as [OrderDto["status"], ...OrderDto["status"][]]);

const ListQuery = z.object({
  status: StatusSchema.optional(),
  date: YmdSchema.optional(),
  slotId: z.string().min(1).max(64).optional(),
  zone: z.string().trim().min(1).max(80).optional(),
  q: z.string().trim().max(200).optional(),
  needsAttention: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

adminOrdersRouter.get("/orders", async (req, res) => {
  const f = parseQuery(ListQuery, req);
  const where: Prisma.OrderWhereInput = {};
  if (f.status) where.status = f.status;
  if (f.date) where.deliveryDate = ymdToDbDate(f.date);
  if (f.slotId) where.deliverySlotId = f.slotId;
  if (f.zone) where.deliveryZoneName = f.zone;
  if (f.needsAttention) where.needsAttention = f.needsAttention === "true";
  if (f.q) {
    const num = /^#?\d{1,9}$/.test(f.q) ? Number(f.q.replace("#", "")) : null;
    where.OR = [
      { buyerEmail: { contains: f.q, mode: "insensitive" } },
      ...(num !== null ? [{ orderNumber: num }] : []),
    ];
  }
  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
  ]);
  res.json({ orders: await toOrderDtos(rows), total, page: f.page, pageSize: f.pageSize });
});

async function orderWithEvents(id: string): Promise<OrderDto> {
  const order = await loadOrderDto({ id }, { events: true });
  if (!order) throw notFound("Order");
  return order;
}

adminOrdersRouter.get("/orders/:id", async (req, res) => {
  res.json({ order: await orderWithEvents(IdParam.parse(req.params.id)) });
});

const PatchOrder = z
  .object({
    status: StatusSchema.optional(),
    note: z.string().trim().min(1).max(2000).optional(),
    needsAttention: z.boolean().optional(),
  })
  .refine((b) => b.status !== undefined || b.note !== undefined || b.needsAttention !== undefined, {
    message: "Nothing to update",
  });

adminOrdersRouter.patch("/orders/:id", async (req, res) => {
  const id = IdParam.parse(req.params.id);
  const body = parseBody(PatchOrder, req);
  const actor = currentUser(req).id;
  if (!(await prisma.order.count({ where: { id } }))) throw notFound("Order");

  if (body.status) {
    if (body.status === "PAID" || body.status === "REFUNDED") {
      throw invalid("PAID and REFUNDED are set by payments and refunds only", "status");
    }
    await changeOrderStatus(id, body.status, actor);
  }
  if (body.note) await addOrderNote(id, body.note, actor);
  if (body.needsAttention !== undefined) {
    await prisma.$transaction([
      prisma.order.update({ where: { id }, data: { needsAttention: body.needsAttention } }),
      prisma.orderEvent.create({
        data: { orderId: id, type: "ATTENTION", data: { needsAttention: body.needsAttention }, actorId: actor },
      }),
    ]);
  }
  res.json({ order: await orderWithEvents(id) });
});

const RefundBody = z.object({ amountCents: z.number().int().min(1).optional() });

adminOrdersRouter.post("/orders/:id/refund", async (req, res) => {
  const id = IdParam.parse(req.params.id);
  const { amountCents } = parseBody(RefundBody, req);
  await refundOrder(id, amountCents, currentUser(req).id);
  res.json({ order: await orderWithEvents(id) });
});

// ---------------------------------------------------------------- Delivery run

/** Orders that actually go out on the day. */
const RUN_STATUSES = ["PAID", "IN_PREPARATION", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const NO_ZONE = "Unknown zone";

adminOrdersRouter.get("/delivery-run", async (req, res) => {
  const { date } = parseQuery(z.object({ date: YmdSchema.optional() }), req);
  const day = date ?? businessNow().today;
  const rows = await prisma.order.findMany({
    where: { deliveryDate: ymdToDbDate(day), status: { in: [...RUN_STATUSES] } },
    include: orderInclude,
    orderBy: [{ suburb: "asc" }, { orderNumber: "asc" }],
  });
  const [dtos, slotRows] = await Promise.all([
    toOrderDtos(rows),
    prisma.deliverySlot.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.deliverySlotId))] } } }),
  ]);
  const startOf = new Map(slotRows.map((s) => [s.id, s.startTime]));

  const bySlot = new Map<string, { slot: { id: string; label: string }; start: string; zones: Map<string, OrderDto[]> }>();
  rows.forEach((row, i) => {
    const s = row.deliverySlot;
    let group = bySlot.get(s.id);
    if (!group) {
      group = { slot: { id: s.id, label: s.label }, start: startOf.get(s.id) ?? "", zones: new Map() };
      bySlot.set(s.id, group);
    }
    const zone = row.deliveryZoneName ?? NO_ZONE;
    const list = group.zones.get(zone) ?? [];
    list.push(dtos[i]!);
    group.zones.set(zone, list);
  });

  const slots = [...bySlot.values()]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((g) => ({
      slot: g.slot,
      zones: [...g.zones.entries()]
        .sort(([a], [b]) => (a === NO_ZONE ? 1 : b === NO_ZONE ? -1 : a.localeCompare(b)))
        .map(([zoneName, orders]) => ({ zoneName, orders })),
    }));
  res.json({ date: day, slots });
});

/** Pins for the delivery-run map: orders going out on the date that have a drop-off pin. */
adminOrdersRouter.get("/delivery-run/map", async (req, res) => {
  const { date } = parseQuery(z.object({ date: YmdSchema.optional() }), req);
  const day = date ?? businessNow().today;
  const rows = await prisma.order.findMany({
    where: {
      deliveryDate: ymdToDbDate(day),
      status: { in: [...RUN_STATUSES] },
      deliveryLat: { not: null },
      deliveryLng: { not: null },
    },
    include: { deliverySlot: { select: { id: true, label: true } } },
    orderBy: { orderNumber: "asc" },
  });
  const pins: DeliveryPinDto[] = rows.map((o) => ({
    orderId: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    lat: o.deliveryLat!,
    lng: o.deliveryLng!,
    slotId: o.deliverySlot.id,
    slotLabel: o.deliverySlot.label,
    zoneName: o.deliveryZoneName,
    recipientName: o.recipientName,
    addressLine1: o.addressLine1,
    suburb: o.suburb,
    pinAdjusted: o.pinAdjusted,
  }));
  res.json({ date: day, pins });
});
