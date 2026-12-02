import { Router } from "express";
import argon2 from "argon2";
import { z } from "zod";
import {
  EmailSchema,
  ForgotPasswordSchema,
  LoginSchema,
  RegisterSchema,
  ResetPasswordSchema,
  TokenSchema,
  type UserDto,
} from "@bloom/shared";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";
import { randomToken, sha256 } from "../lib/crypto.js";
import { sendEmail } from "../lib/email.js";
import { verifyNeonAuthToken } from "../lib/neonAuth.js";
import { resetPasswordEmail, verifyEmail } from "../emails/templates.js";
import { businessInfo } from "../services/settings.js";
import { endSession, requireUser, currentUser, startSession } from "../middleware/auth.js";
import { strictLimiter } from "../middleware/rateLimit.js";
import { parseBody } from "../middleware/validate.js";
import type { TokenType } from "../generated/prisma/client.js";

export const authRouter = Router();

const HOUR = 3_600_000;
const VERIFY_TTL_MS = 24 * HOUR;
const RESET_TTL_MS = 1 * HOUR;
const HASH_OPTIONS = { type: argon2.argon2id } as const;

/** Used to spend the same time verifying a password when the email is unknown. */
const dummyHash = argon2.hash(randomToken(), HASH_OPTIONS);

export function toUserDto(u: {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: "CUSTOMER" | "ADMIN";
  emailVerified: Date | null;
}): UserDto {
  return { id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role, emailVerified: !!u.emailVerified };
}

/** Creates a single-use email token (only its sha256 is stored) and returns the raw token. */
async function issueToken(userId: string, type: TokenType, ttlMs: number): Promise<string> {
  // One live token per purpose: older unused links stop working.
  await prisma.emailToken.deleteMany({ where: { userId, type, usedAt: null } });
  const token = randomToken();
  await prisma.emailToken.create({
    data: { id: sha256(token), userId, type, expiresAt: new Date(Date.now() + ttlMs) },
  });
  return token;
}

/** Returns the token row if it is valid, unused and not expired. */
async function findLiveToken(token: string, type: TokenType) {
  const row = await prisma.emailToken.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!row || row.type !== type || row.usedAt || row.expiresAt < new Date()) {
    throw new HttpError(400, "INVALID_TOKEN", "This link is invalid or has expired");
  }
  return row;
}

async function sendVerification(userId: string, email: string): Promise<void> {
  const token = await issueToken(userId, "VERIFY_EMAIL", VERIFY_TTL_MS);
  const link = `${env.WEB_ORIGIN}/account/verify?token=${encodeURIComponent(token)}`;
  await sendEmail(verifyEmail(email, link, await businessInfo()));
}

authRouter.post("/auth/register", strictLimiter, async (req, res) => {
  const input = parseBody(RegisterSchema, req);
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists");

  const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);
  const user = await prisma.user
    .create({ data: { email: input.email, passwordHash, name: input.name || null } })
    .catch((err: { code?: string }) => {
      if (err?.code === "P2002") throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists");
      throw err;
    });

  if (req.sessionId) await endSession(req, res);
  await startSession(res, user.id);
  await sendVerification(user.id, user.email);
  res.status(201).json({ user: toUserDto(user) });
});

authRouter.post("/auth/login", strictLimiter, async (req, res) => {
  const input = parseBody(LoginSchema, req);
  const user = await prisma.user.findUnique({ where: { email: input.email } });

  let ok = false;
  if (user?.passwordHash) {
    ok = await argon2.verify(user.passwordHash, input.password).catch(() => false);
  } else {
    // Equalise timing so responses don't reveal which emails have accounts.
    await argon2.verify(await dummyHash, input.password).catch(() => false);
  }
  if (!user || !ok) throw new HttpError(401, "BAD_CREDENTIALS", "Email or password is incorrect");

  if (req.sessionId) await endSession(req, res);
  await startSession(res, user.id);
  res.json({ user: toUserDto(user) });
});

authRouter.post("/auth/logout", strictLimiter, async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

const NeonTokenSchema = z.object({ token: z.string().min(20).max(4000) });

/**
 * Neon Auth bridge: the web app signs the user in with Neon Auth (Managed Better Auth), then posts the
 * Neon JWT here. We verify it against the Neon Auth JWKS and start a normal bloom session for the
 * local User with that email (created as a CUSTOMER if new), so roles, orders and the rest of the API
 * keep working unchanged.
 *
 * Only verified emails are accepted: otherwise anyone could sign up on Neon Auth with someone else's
 * address (e.g. the admin's) and be linked to their account.
 */
authRouter.post("/auth/neon", strictLimiter, async (req, res) => {
  const { token } = parseBody(NeonTokenSchema, req);
  const claims = await verifyNeonAuthToken(token);
  if (!claims.emailVerified) {
    throw new HttpError(403, "EMAIL_NOT_VERIFIED", "Verify your email with the code we sent, then sign in again");
  }

  const email = EmailSchema.parse(claims.email);
  const now = new Date();
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.upsert({
      where: { email },
      create: { email, name: claims.name || null, emailVerified: now },
      update: {},
    });
    if (!u.emailVerified) {
      // Neon Auth proved ownership of this email: same effect as our own verify link.
      await tx.user.update({ where: { id: u.id }, data: { emailVerified: now } });
      u.emailVerified = now;
    }
    await tx.order.updateMany({
      where: { userId: null, buyerEmail: { equals: email, mode: "insensitive" } },
      data: { userId: u.id },
    });
    return u;
  });

  await startSession(res, user.id);
  res.json({ user: toUserDto(user) });
});

authRouter.post("/auth/verify-email", strictLimiter, async (req, res) => {
  const { token } = parseBody(TokenSchema, req);
  const row = await findLiveToken(token, "VERIFY_EMAIL");
  const now = new Date();

  const linkedOrders = await prisma.$transaction(async (tx) => {
    // Conditional update so the same link can't be redeemed twice concurrently.
    const used = await tx.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
    if (!used.count) throw new HttpError(400, "INVALID_TOKEN", "This link is invalid or has expired");
    await tx.user.update({ where: { id: row.userId }, data: { emailVerified: row.user.emailVerified ?? now } });
    // The user proved they own this email: past guest orders made with it become theirs.
    const linked = await tx.order.updateMany({
      where: { userId: null, buyerEmail: { equals: row.user.email, mode: "insensitive" } },
      data: { userId: row.userId },
    });
    return linked.count;
  });

  res.json({ verified: true, linkedOrders });
});

authRouter.post("/auth/resend-verification", strictLimiter, requireUser, async (req, res) => {
  const user = currentUser(req);
  if (!user.emailVerified) await sendVerification(user.id, user.email);
  res.status(204).end();
});

authRouter.post("/auth/forgot-password", strictLimiter, async (req, res) => {
  const { email } = parseBody(ForgotPasswordSchema, req);
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
  if (user) {
    const token = await issueToken(user.id, "RESET_PASSWORD", RESET_TTL_MS);
    const link = `${env.WEB_ORIGIN}/account/reset?token=${encodeURIComponent(token)}`;
    await sendEmail(resetPasswordEmail(user.email, link, await businessInfo()));
  }
  // Always 204: never reveal whether an account exists.
  res.status(204).end();
});

authRouter.post("/auth/reset-password", strictLimiter, async (req, res) => {
  const input = parseBody(ResetPasswordSchema, req);
  const row = await findLiveToken(input.token, "RESET_PASSWORD");
  const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);

  await prisma.$transaction(async (tx) => {
    const used = await tx.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (!used.count) throw new HttpError(400, "INVALID_TOKEN", "This link is invalid or has expired");
    await tx.user.update({ where: { id: row.userId }, data: { passwordHash } });
    // Log out everywhere: a reset usually means the old password may be known to someone else.
    await tx.session.deleteMany({ where: { userId: row.userId } });
    await tx.emailToken.deleteMany({ where: { userId: row.userId, type: "RESET_PASSWORD", usedAt: null } });
  });

  if (req.sessionId) await endSession(req, res);
  res.status(204).end();
});
