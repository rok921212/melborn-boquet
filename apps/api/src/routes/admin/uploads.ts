import express, { Router, type RequestHandler } from "express";
import { z } from "zod";
import { env } from "../../lib/env.js";
import { HttpError, notFound } from "../../lib/errors.js";
import { randomToken } from "../../lib/crypto.js";
import { ALL_UPLOAD_CONTENT_TYPES, isSafeKey, publicUrlFor, putObject, signedPutUrl, uploadTypeFor } from "../../lib/storage.js";
import { parseBody } from "../../middleware/validate.js";

export const adminUploadsRouter = Router();

const FOLDERS = ["products", "models", "templates"] as const;
const TTL_MS = 10 * 60_000;

/** Local-mode upload keys handed out by POST /admin/uploads, so the PUT only accepts keys we issued. */
const issued = new Map<string, { contentType: string; maxBytes: number; expiresAt: number }>();

function rememberKey(key: string, contentType: string, maxBytes: number) {
  const now = Date.now();
  for (const [k, v] of issued) if (v.expiresAt < now) issued.delete(k);
  issued.set(key, { contentType, maxBytes, expiresAt: now + TTL_MS });
}

const UploadRequest = z.object({
  contentType: z.enum(ALL_UPLOAD_CONTENT_TYPES as [string, ...string[]]),
  folder: z.enum(FOLDERS),
});

adminUploadsRouter.post("/uploads", async (req, res) => {
  const { contentType, folder } = parseBody(UploadRequest, req);
  // Each folder has its own types and limits ("models" takes .glb/.ktx2/textures up to 8 MB).
  const type = uploadTypeFor(folder, contentType);
  if (!type) {
    const message = `The "${folder}" folder doesn't accept ${contentType} files`;
    throw new HttpError(400, "VALIDATION", message, [{ path: ["contentType"], message }]);
  }
  const key = `${folder}/${randomToken(12)}.${type.ext}`;
  const headers = { "Content-Type": contentType };

  const signed = await signedPutUrl(key, contentType);
  if (signed) {
    res.json({ key, uploadUrl: signed, method: "PUT", headers, publicUrl: publicUrlFor(key), maxBytes: type.maxBytes });
    return;
  }
  rememberKey(key, contentType, type.maxBytes);
  const uploadUrl = `${env.API_PUBLIC_URL.replace(/\/$/, "")}/v1/admin/uploads/local/${key}`;
  res.json({ key, uploadUrl, method: "PUT", headers, publicUrl: publicUrlFor(key), maxBytes: type.maxBytes });
});

/** Checks the key and content type, then reads the body with the type's size limit. */
const readUpload: RequestHandler = (req, res, next) => {
  const key = `${req.params.folder}/${req.params.file}`;
  const grant = issued.get(key);
  if (!isSafeKey(key) || !grant || grant.expiresAt < Date.now()) return next(notFound("Upload"));
  const contentType = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (contentType !== grant.contentType) {
    return next(new HttpError(415, "UNSUPPORTED_TYPE", `Expected ${grant.contentType}`));
  }
  const maxBytes = grant.maxBytes;
  express.raw({ type: () => true, limit: maxBytes })(req, res, (err?: unknown) => {
    if (err && (err as { type?: string }).type === "entity.too.large") {
      return next(new HttpError(413, "TOO_LARGE", `Files of this type can be at most ${maxBytes} bytes`));
    }
    next(err);
  });
};

adminUploadsRouter.put("/uploads/local/:folder/:file", readUpload, async (req, res) => {
  if (env.STORAGE_BUCKET) throw notFound();
  const key = `${req.params.folder}/${req.params.file}`;
  const body = req.body as unknown;
  if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, "EMPTY_UPLOAD", "No file received");
  const contentType = issued.get(key)!.contentType;
  const publicUrl = await putObject(key, body, contentType);
  issued.delete(key);
  res.json({ key, publicUrl });
});
