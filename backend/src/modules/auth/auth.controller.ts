import type { Request, Response, NextFunction } from "express";
import { registerSchema, loginSchema, emailActionSchema, tokenSchema, resetSchema, changePasswordSchema } from "./auth.validation.js";
import * as authService from "./auth.service.js";
import * as accountService from "./account.service.js";
import { COOKIE_NAME, cookieOptions, verifiedClaims } from "./session.js";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";

export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validatedData = registerSchema.parse(req.body);
    await authService.registerUser(validatedData);
    res.status(201).json({
      success: true,
      message: "If this address can be registered, check its email for a verification link.",
    });
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 409) {
      res.status(201).json({ success: true,
        message: "If this address can be registered, check its email for a verification link." });
      return;
    }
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

export async function updateProfile(req: Request, res: Response): Promise<void> {
  const { name } = registerSchema.pick({ name: true }).strict().parse(req.body);
  await prisma.user.update({ where: { id: req.auth!.user.id }, data: { name } });
  res.json({ success: true, data: { ...req.auth!.user, name } });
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

const action = (work: (req: Request) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try { await work(req); res.json({ success: true, message: "Request processed" }); } catch (error) { next(error); }
};
export const resendVerification = action(async req => {
  const { email } = emailActionSchema.parse(req.body);
  await accountService.resendVerification(email);
});
export const forgotPassword = action(async req => {
  const { email } = emailActionSchema.parse(req.body);
  await accountService.forgotPassword(email);
});
export const verifyEmail = action(async req => {
  const { token } = tokenSchema.parse(req.body);
  await accountService.verifyEmail(token);
});
export const resetPassword = action(async req => {
  const { token, password } = resetSchema.parse(req.body);
  await accountService.resetPassword(token, password);
});
export const changePassword = action(async req => {
  const { currentPassword, password } = changePasswordSchema.parse(req.body);
  await accountService.changePassword(req.auth!.user.id, currentPassword, password);
});
