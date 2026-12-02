import { Router } from "express";
import { z } from "zod";
import { DesignSchema } from "@bloom/shared";
import { parseBody } from "../middleware/validate.js";
import { priceAndValidateDesign, toDesignDto } from "../services/designs.js";
import { prisma } from "../lib/prisma.js";
import { HttpError, notFound } from "../lib/errors.js";
import { randomToken } from "../lib/crypto.js";
import { ALLOWED_UPLOAD_TYPES, putObject } from "../lib/storage.js";

export const designsRouter = Router();

const SaveDesignSchema = z.object({
  design: DesignSchema,
  name: z.string().trim().max(80).optional(),
  save: z.boolean().optional(),
});

/** Validates + prices a design against the live catalogue and stores it. */
designsRouter.post("/designs", async (req, res) => {
  const body = parseBody(SaveDesignSchema, req);
  const priced = await priceAndValidateDesign(body.design);
  if (priced.issues.length) {
    throw new HttpError(422, "DESIGN_INVALID", priced.issues[0]!.message, { issues: priced.issues });
  }
  const row = await prisma.design.create({
    data: {
      userId: req.user?.id ?? null,
      data: body.design,
      priceCents: priced.priceCents,
      name: body.name || null,
      saved: Boolean(body.save && req.user),
    },
  });
  res.status(201).json({ design: toDesignDto(row) });
});

const MAX_THUMBNAIL_BYTES = 1024 * 1024;
const DATA_URL_RE = /^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;

const ThumbnailSchema = z.object({ dataUrl: z.string().max(1_500_000) });

/** Checks the file's magic bytes so the declared type can't lie. */
function looksLike(type: string, buf: Buffer): boolean {
  if (type === "image/png") return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (type === "image/webp") return buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

/**
 * Stores the builder's canvas snapshot. Allowed for the owner, or (for guest designs) only while
 * the design has no thumbnail yet, so a leaked id can't be used to replace someone's image.
 */
designsRouter.post("/designs/:id/thumbnail", async (req, res) => {
  const id = z.string().min(1).max(40).parse(req.params.id);
  const { dataUrl } = parseBody(ThumbnailSchema, req);
  const design = await prisma.design.findUnique({ where: { id } });
  if (!design) throw notFound("Design");

  const isOwner = !!design.userId && design.userId === req.user?.id;
  const guestFirstUpload = !design.userId && !design.thumbnailUrl;
  if (!isOwner && !guestFirstUpload) throw new HttpError(403, "FORBIDDEN", "You can't change this design's image");

  const m = DATA_URL_RE.exec(dataUrl);
  if (!m) throw new HttpError(400, "BAD_IMAGE", "Thumbnail must be a base64 PNG, WebP or JPEG data URL");
  const contentType = m[1]!;
  const bytes = Buffer.from(m[2]!, "base64");
  if (bytes.length === 0 || bytes.length > MAX_THUMBNAIL_BYTES) {
    throw new HttpError(400, "BAD_IMAGE", "Thumbnail must be at most 1 MB");
  }
  if (!looksLike(contentType, bytes)) throw new HttpError(400, "BAD_IMAGE", "Thumbnail data doesn't match its type");

  const key = `thumbnails/${randomToken(16)}.${ALLOWED_UPLOAD_TYPES[contentType]!.ext}`;
  const thumbnailUrl = await putObject(key, bytes, contentType);
  await prisma.design.update({ where: { id }, data: { thumbnailUrl } });
  res.json({ thumbnailUrl });
});

designsRouter.get("/designs/share/:token", async (req, res) => {
  const token = z.string().min(1).max(60).safeParse(req.params.token);
  if (!token.success) throw notFound("Design");
  const row = await prisma.design.findUnique({ where: { shareToken: token.data } });
  if (!row) throw notFound("Design");
  res.json({ design: toDesignDto(row) });
});
