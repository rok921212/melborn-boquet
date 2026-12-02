import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from "express";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { randomToken, sha256 } from "../lib/crypto.js";

export const SESSION_COOKIE = "bloom_session";
const SESSION_DAYS = 30;
const DAY = 86_400_000;

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: "CUSTOMER" | "ADMIN";
  emailVerified: Date | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
    }
  }
}

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  domain: env.COOKIE_DOMAIN,
  maxAge: SESSION_DAYS * DAY,
});

export async function startSession(res: Response, userId: string): Promise<void> {
  const token = randomToken();
  await prisma.session.create({
    data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * DAY) },
  });
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

export async function endSession(req: Request, res: Response): Promise<void> {
  if (req.sessionId) await prisma.session.deleteMany({ where: { id: req.sessionId } });
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
}

/** Reads the session cookie (if any) and attaches req.user. Rolling 30-day expiry. */
export const loadSession: RequestHandler = async (req, res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return next();

  const id = sha256(token);
  const session = await prisma.session.findUnique({ where: { id }, include: { user: true } });
  if (!session || session.expiresAt < new Date()) {
    if (session) await prisma.session.delete({ where: { id } }).catch(() => {});
    res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
    return next();
  }

  // Extend at most once a day.
  if (session.expiresAt.getTime() - Date.now() < (SESSION_DAYS - 1) * DAY) {
    await prisma.session.update({ where: { id }, data: { expiresAt: new Date(Date.now() + SESSION_DAYS * DAY) } });
    res.cookie(SESSION_COOKIE, token, cookieOptions());
  }

  const u = session.user;
  req.sessionId = id;
  req.user = { id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role, emailVerified: u.emailVerified };
  next();
};

export function requireUser(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, "UNAUTHENTICATED", "Please log in"));
  next();
}

/** Admin check happens here on the API; the Next.js admin UI check is only cosmetic. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, "UNAUTHENTICATED", "Please log in"));
  if (req.user.role !== "ADMIN") return next(new HttpError(403, "FORBIDDEN", "Admins only"));
  next();
}

/** Typed accessor for handlers mounted behind requireUser/requireAdmin. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, "UNAUTHENTICATED", "Please log in");
  return req.user;
}
