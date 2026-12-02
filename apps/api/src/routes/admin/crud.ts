import type { Router } from "express";
import { z } from "zod";
import { dbDateToYmd, YmdSchema, ymdToDbDate } from "@bloom/shared";
import { HttpError, notFound } from "../../lib/errors.js";
import { parseBody } from "../../middleware/validate.js";
import { Prisma } from "../../generated/prisma/client.js";

export const IdParam = z.string().min(1).max(64);
export const HexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #aabbcc");
export const HhMm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm (24-hour)");
export const Cents = z.number().int().min(0).max(10_000_000);
/** Asset URL: absolute http(s) or a site-relative path. */
export const AssetUrl = z
  .string()
  .trim()
  .max(500)
  .refine((s) => s.startsWith("/") || /^https?:\/\//.test(s), "Use an absolute URL or a path starting with /");
export { YmdSchema };

/** Turns known Prisma errors into API errors (unique → 409, missing → 404, still referenced → 409). */
export function mapPrismaError(err: unknown): unknown {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return new HttpError(409, "CONFLICT", "That value is already in use", { target: err.meta?.target });
    if (err.code === "P2025") return new HttpError(404, "NOT_FOUND", "Resource not found");
    if (err.code === "P2003") return new HttpError(409, "IN_USE", "This item is still referenced by other records");
  }
  return err;
}

export async function db<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    throw mapPrismaError(err);
  }
}

/** Minimal structural view of a Prisma model delegate, so one helper serves every resource. */
/* eslint-disable @typescript-eslint/no-explicit-any */
interface Delegate {
  findMany(args: any): Promise<any[]>;
  findUnique(args: any): Promise<any>;
  create(args: any): Promise<any>;
  update(args: any): Promise<any>;
  delete(args: any): Promise<any>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

type Row = Record<string, unknown>;

export interface CrudOptions<S extends z.ZodObject> {
  /** URL segment under /admin, e.g. "coupons" */
  path: string;
  model: Delegate;
  /** Create schema. PATCH uses `schema.partial()`; keep cross-field rules in `validate`. */
  schema: S;
  /** Soft delete (active=false) instead of a hard delete. */
  softDelete?: boolean;
  /** Postgres DATE columns exchanged as YYYY-MM-DD. */
  dateFields?: string[];
  include?: Record<string, unknown>;
  orderBy?: unknown;
  /** Cross-field checks on the merged record (existing row + changes). Throw HttpError to reject. */
  validate?: (merged: Row) => void;
  /** Final tweak of the data written to Prisma. */
  toData?: (input: Row) => Row;
}

export const invalid = (message: string, path?: string) =>
  new HttpError(400, "VALIDATION", message, path ? [{ path: [path], message }] : undefined);

export function crud<S extends z.ZodObject>(router: Router, o: CrudOptions<S>): void {
  const dateFields = o.dateFields ?? [];
  const patchSchema = o.schema.partial();

  const toItem = (row: Row): Row => {
    const out: Row = { ...row };
    for (const f of dateFields) if (out[f] instanceof Date) out[f] = dbDateToYmd(out[f] as Date);
    return out;
  };
  const toData = (input: Row): Row => {
    const out: Row = { ...input };
    for (const f of dateFields) if (typeof out[f] === "string") out[f] = ymdToDbDate(out[f] as string);
    return o.toData ? o.toData(out) : out;
  };
  const include = o.include ? { include: o.include } : {};

  router.get(`/${o.path}`, async (_req, res) => {
    const rows = await o.model.findMany({ ...include, ...(o.orderBy ? { orderBy: o.orderBy } : {}), take: 1000 });
    res.json({ items: rows.map(toItem) });
  });

  router.post(`/${o.path}`, async (req, res) => {
    const input = parseBody(o.schema, req) as Row;
    o.validate?.(input);
    const row = await db(o.model.create({ data: toData(input), ...include }));
    res.status(201).json({ item: toItem(row) });
  });

  router.patch(`/${o.path}/:id`, async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const parsed = parseBody(patchSchema, req) as Row;
    // Zod 4 applies defaults inside optional fields; a PATCH must only touch the keys it sent.
    const sent = new Set(Object.keys((req.body ?? {}) as object));
    const input = Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.has(k)));
    const existing = (await o.model.findUnique({ where: { id } })) as Row | null;
    if (!existing) throw notFound();
    if (o.validate) {
      const merged: Row = { ...toItem(existing) };
      for (const [k, v] of Object.entries(input)) if (v !== undefined) merged[k] = v;
      o.validate(merged);
    }
    const row = await db(o.model.update({ where: { id }, data: toData(input), ...include }));
    res.json({ item: toItem(row) });
  });

  router.delete(`/${o.path}/:id`, async (req, res) => {
    const id = IdParam.parse(req.params.id);
    if (o.softDelete) await db(o.model.update({ where: { id }, data: { active: false } }));
    else await db(o.model.delete({ where: { id } }));
    res.status(204).end();
  });
}
