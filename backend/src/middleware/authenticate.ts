import type { RequestHandler } from "express";
import prisma from "../lib/prisma.js";
import { verifiedClaims } from "../modules/auth/session.js";
import type { SafeUser } from "../modules/auth/auth.service.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { user: SafeUser; sessionId: string };
    }
  }
}

export const authenticate: RequestHandler = async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const claims = verifiedClaims(req);
  const session = claims && await prisma.session.findFirst({
    where: {
      id: claims.sessionId, userId: claims.userId, revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { user: { select: { id: true, name: true, email: true, createdAt: true, emailVerifiedAt: true } } },
  });
  if (!session || !claims) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }
  if (!session.user.emailVerifiedAt) {
    res.status(403).json({ success: false, message: "Email verification required" });
    return;
  }
  const { emailVerifiedAt: _verified, ...user } = session.user;
  req.auth = { user, sessionId: claims.sessionId };
  next();
};
