"use client";

import { api, API_URL, ApiError } from "@/lib/api";

export type UploadFolder = "products" | "models" | "templates";

interface UploadTicket {
  key: string;
  uploadUrl: string;
  method: "PUT";
  headers?: Record<string, string>;
  publicUrl: string;
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a, window.location.href).origin === new URL(b, window.location.href).origin;
  } catch {
    return false;
  }
}

/** Browsers often report "" or application/octet-stream for .glb/.ktx2, so those go by extension. */
const BY_EXTENSION: Record<string, string> = {
  glb: "model/gltf-binary",
  ktx2: "image/ktx2",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

export function uploadContentType(file: File): string {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "glb" || ext === "ktx2") return BY_EXTENSION[ext]!;
  if (file.type && file.type !== "application/octet-stream") return file.type;
  return BY_EXTENSION[ext] ?? "application/octet-stream";
}

/** POST /admin/uploads for an upload URL, PUT the bytes there, return the public URL to store. */
export async function uploadFile(file: File, folder: UploadFolder): Promise<string> {
  const contentType = uploadContentType(file);
  const ticket = await api.post<UploadTicket>("/admin/uploads", { contentType, folder });
  const res = await fetch(ticket.uploadUrl, {
    method: ticket.method ?? "PUT",
    headers: { "Content-Type": contentType, ...ticket.headers },
    body: file,
    // Local-disk uploads go through the API (session cookie needed); signed S3/R2 URLs must not send cookies.
    credentials: sameOrigin(ticket.uploadUrl, API_URL) ? "include" : "omit",
  });
  if (!res.ok) throw new ApiError(res.status, "UPLOAD_FAILED", `Upload failed (${res.status})`);
  return ticket.publicUrl;
}
