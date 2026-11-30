import type { Request, Response, NextFunction } from "express";
import { registerSchema, loginSchema } from "./auth.validation.js";
import * as authService from "./auth.service.js";
import { COOKIE_NAME, cookieOptions, verifiedClaims } from "./session.js";
import prisma from "../../lib/prisma.js";

export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validatedData = registerSchema.parse(req.body);
    const user = await authService.registerUser(validatedData);

    res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validatedData = loginSchema.parse(req.body);
    const { token, expiresAt, user } = await authService.loginUser(validatedData);

    res.cookie(COOKIE_NAME, token, { ...cookieOptions(), expires: expiresAt, maxAge: expiresAt.getTime() - Date.now() });

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

export function me(req: Request, res: Response): void {
  res.json({ success: true, data: req.auth!.user });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const claims = verifiedClaims(req);
  if (claims) {
    await prisma.session.updateMany({
      where: { id: claims.sessionId, userId: claims.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
  }
  res.clearCookie(COOKIE_NAME, cookieOptions());
  res.json({ success: true, message: "Logged out" });
}
