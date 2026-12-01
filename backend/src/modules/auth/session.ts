import { randomUUID } from "node:crypto";
import type { CookieOptions, Request } from "express";
import jwt from "jsonwebtoken";
import prisma from "../../lib/prisma.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const COOKIE_NAME = "token";
const issuer = "caflow-api";
const audience = "caflow-web";
const lifetimeSeconds = 3600;

export function signingSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret.trim(), "utf8") < 32
    || new Set(secret).size < 8 || /^(your[-_ ]|change[-_ ]?me|replace[-_ ]|example)/i.test(secret)) {
    throw new Error("Configure JWT_SECRET with at least 32 random bytes before starting the API.");
  }
  return secret;
}

export function cookieOptions(): CookieOptions {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" };
}

export async function issueSession(userId: string, db: Prisma.TransactionClient = prisma) {
  const id = randomUUID();
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + lifetimeSeconds;
  const expiresAt = new Date(exp * 1000);
  const token = jwt.sign({ sub: userId, jti: id, iat, exp }, signingSecret(), {
    algorithm: "HS256", issuer, audience,
  });
  // The token leaves this function only after its database session exists.
  await db.session.create({ data: { id, userId, expiresAt } });
  return { token, expiresAt };
}

export function verifiedClaims(req: Request) {
  const matches = (req.headers.cookie ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(COOKIE_NAME + "="));
  if (matches.length !== 1) return null;

  const secret = signingSecret();
  try {
    const token = matches[0].slice(COOKIE_NAME.length + 1);
    const claims = jwt.verify(token, secret, { algorithms: ["HS256"], issuer, audience });
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (typeof claims === "string" || typeof claims.sub !== "string" || !uuid.test(claims.sub)
      || typeof claims.jti !== "string" || !uuid.test(claims.jti)
      || typeof claims.iat !== "number" || !Number.isSafeInteger(claims.iat)
      || typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp)
      || claims.iat > Math.floor(Date.now() / 1000) || claims.exp - claims.iat !== lifetimeSeconds
      || claims.aud !== audience) return null;
    return { userId: claims.sub, sessionId: claims.jti };
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null;
    throw error;
  }
}
