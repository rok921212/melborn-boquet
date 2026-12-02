import { Router } from "express";
import { z } from "zod";
import {
  AddressSchema, AddressBaseSchema,
  DesignSchema,
  inMelbourneBounds,
  ProfileSchema,
  type AddressDto,
  type CartItem,
} from "@bloom/shared";
import { prisma } from "../lib/prisma.js";
import { HttpError, notFound } from "../lib/errors.js";
import { currentUser, requireUser } from "../middleware/auth.js";
import { parseBody } from "../middleware/validate.js";
import { orderInclude, toOrderDtos } from "../services/orders.js";
import { priceAndValidateDesign, toDesignDto } from "../services/designs.js";
import { toUserDto } from "./auth.js";
import type { Address } from "../generated/prisma/client.js";

export const meRouter = Router();

const MAX_ADDRESSES = 30;
const IdParam = z.string().min(1).max(64);

function toAddressDto(a: Address): AddressDto {
  return {
    id: a.id,
    label: a.label,
    name: a.name,
    line1: a.line1,
    line2: a.line2,
    suburb: a.suburb,
    postcode: a.postcode,
    phone: a.phone,
    lat: a.lat,
    lng: a.lng,
    placeId: a.placeId,
  };
}

/** Optional text fields: an empty string clears the value. */
const orNull = (v: string | undefined) => (v === undefined ? undefined : v === "" ? null : v);

// ---------------------------------------------------------------- Profile

meRouter.get("/me", (req, res) => {
  res.json({ user: req.user ? toUserDto(req.user) : null });
});

meRouter.patch("/me", requireUser, async (req, res) => {
  const input = parseBody(ProfileSchema, req);
  const user = await prisma.user.update({
    where: { id: currentUser(req).id },
    data: { name: orNull(input.name), phone: orNull(input.phone) },
  });
  res.json({ user: toUserDto(user) });
});

// ---------------------------------------------------------------- Orders

meRouter.get("/me/orders", requireUser, async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { userId: currentUser(req).id },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ orders: await toOrderDtos(orders) });
});

interface ReorderLine {
  item: CartItem;
  name: string;
  unitPriceCents: number;
  thumbnailUrl?: string;
}

/** Rebuilds cart lines from a past order using today's catalogue and prices. */
meRouter.post("/me/orders/:id/reorder", requireUser, async (req, res) => {
  const id = IdParam.parse(req.params.id);
  const order = await prisma.order.findFirst({
    where: { id, userId: currentUser(req).id },
    include: { items: true },
  });
  if (!order) throw notFound("Order");

  const lines: ReorderLine[] = [];
  const skipped: string[] = [];

  for (const it of order.items) {
    if (it.type === "PRODUCT" && it.productSizeId) {
      const quantity = Math.min(it.quantity, 20);
      const size = await prisma.productSize.findUnique({ where: { id: it.productSizeId }, include: { product: true } });
      if (size && size.product.active && (size.stock === null || size.stock >= quantity)) {
        lines.push({
          item: { type: "PRODUCT", productSizeId: size.id, quantity },
          name: `${size.product.name} — ${size.name}`,
          unitPriceCents: size.priceCents,
          ...(size.product.images[0] ? { thumbnailUrl: size.product.images[0] } : {}),
        });
        continue;
      }
    } else if (it.type === "ADDON" && it.addonId) {
      const quantity = Math.min(it.quantity, 20);
      const addon = await prisma.addon.findUnique({ where: { id: it.addonId } });
      if (addon && addon.active && (addon.stock === null || addon.stock >= quantity)) {
        lines.push({
          item: { type: "ADDON", addonId: addon.id, quantity },
          name: addon.name,
          unitPriceCents: addon.priceCents,
          ...(addon.image ? { thumbnailUrl: addon.image } : {}),
        });
        continue;
      }
    } else if (it.type === "CUSTOM_DESIGN" && it.designId) {
      const quantity = Math.min(it.quantity, 5);
      const design = await prisma.design.findUnique({ where: { id: it.designId } });
      const parsed = design ? DesignSchema.safeParse(design.data) : null;
      if (design && parsed?.success) {
        const priced = await priceAndValidateDesign(parsed.data);
        if (priced.issues.length === 0) {
          lines.push({
            item: { type: "CUSTOM_DESIGN", designId: design.id, quantity },
            name: `Custom bouquet — ${priced.templateName} (${parsed.data.placements.length} stems)`,
            unitPriceCents: priced.priceCents,
            ...(design.thumbnailUrl ? { thumbnailUrl: design.thumbnailUrl } : {}),
          });
          continue;
        }
      }
    }
    skipped.push(it.nameSnapshot);
  }

  res.json({ lines, skipped });
});

// ---------------------------------------------------------------- Saved designs

meRouter.get("/me/designs", requireUser, async (req, res) => {
  const designs = await prisma.design.findMany({
    where: { userId: currentUser(req).id, saved: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const dtos = designs.flatMap((d) => {
    try {
      return [toDesignDto(d)];
    } catch {
      return []; // skip rows whose JSON no longer matches the schema
    }
  });
  res.json({ designs: dtos });
});

meRouter.delete("/me/designs/:id", requireUser, async (req, res) => {
  const id = IdParam.parse(req.params.id);
  // Orders may reference the design, so it is only removed from the saved list.
  const { count } = await prisma.design.updateMany({
    where: { id, userId: currentUser(req).id },
    data: { saved: false },
  });
  if (!count) throw notFound("Design");
  res.status(204).end();
});

// ---------------------------------------------------------------- Addresses

meRouter.get("/me/addresses", requireUser, async (req, res) => {
  const addresses = await prisma.address.findMany({
    where: { userId: currentUser(req).id },
    orderBy: { id: "asc" },
  });
  res.json({ addresses: addresses.map(toAddressDto) });
});

meRouter.post("/me/addresses", requireUser, async (req, res) => {
  const input = parseBody(AddressSchema, req);
  const userId = currentUser(req).id;
  if ((await prisma.address.count({ where: { userId } })) >= MAX_ADDRESSES) {
    throw new HttpError(400, "TOO_MANY_ADDRESSES", `You can save up to ${MAX_ADDRESSES} addresses`);
  }
  const address = await prisma.address.create({
    data: {
      userId,
      label: input.label || null,
      name: input.name,
      line1: input.line1,
      line2: input.line2 || null,
      suburb: input.suburb,
      postcode: input.postcode,
      phone: input.phone || null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      placeId: input.placeId || null,
    },
  });
  res.status(201).json({ address: toAddressDto(address) });
});

/** PATCH: lat/lng/placeId may be null to remove the saved pin; lat and lng go together. */
const AddressPatchSchema = AddressBaseSchema.partial()
  .extend({
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    placeId: z.string().trim().max(300).nullable().optional(),
  })
  .superRefine((a, ctx) => {
    if ((a.lat === undefined) !== (a.lng === undefined) || (a.lat === null) !== (a.lng === null)) {
      ctx.addIssue({ code: "custom", path: ["lat"], message: "Send both lat and lng" });
    } else if (typeof a.lat === "number" && !inMelbourneBounds({ lat: a.lat, lng: a.lng! })) {
      ctx.addIssue({ code: "custom", path: ["lat"], message: "Pin must be inside Melbourne" });
    }
  });

meRouter.patch("/me/addresses/:id", requireUser, async (req, res) => {
  const id = IdParam.parse(req.params.id);
  const input = parseBody(AddressPatchSchema, req);
  const userId = currentUser(req).id;
  const existing = await prisma.address.findFirst({ where: { id, userId }, select: { id: true } });
  if (!existing) throw notFound("Address");
  const address = await prisma.address.update({
    where: { id },
    data: {
      label: orNull(input.label),
      name: input.name,
      line1: input.line1,
      line2: orNull(input.line2),
      suburb: input.suburb,
      postcode: input.postcode,
      phone: orNull(input.phone),
      lat: input.lat,
      lng: input.lng,
      placeId: input.placeId === undefined ? undefined : input.placeId || null,
    },
  });
  res.json({ address: toAddressDto(address) });
});

meRouter.delete("/me/addresses/:id", requireUser, async (req, res) => {
  const id = IdParam.parse(req.params.id);
  const { count } = await prisma.address.deleteMany({ where: { id, userId: currentUser(req).id } });
  if (!count) throw notFound("Address");
  res.status(204).end();
});
