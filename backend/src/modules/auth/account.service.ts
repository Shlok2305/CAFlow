import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendAccountMail } from "./mail.js";

type Kind = "VERIFY" | "RESET";
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function issue(userId: string, email: string, kind: Kind) {
  const token = randomBytes(32).toString("base64url");
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    await tx.accountActionToken.updateMany({ where: { userId, kind, consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.accountActionToken.create({ data: { userId, kind, tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + (kind === "RESET" ? 15 * 60_000 : 24 * 60 * 60_000)) } });
  });
  await sendAccountMail(email, kind === "RESET" ? "reset" : "verify", token);
}

export const sendVerification = (userId: string, email: string) => issue(userId, email, "VERIFY");

export async function resendVerification(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && !user.emailVerifiedAt) await issue(user.id, user.email, "VERIFY").catch(() => console.error("Verification mail delivery failed"));
}

export async function forgotPassword(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) await issue(user.id, user.email, "RESET").catch(() => console.error("Recovery mail delivery failed"));
}

export async function verifyEmail(token: string) {
  const digest = hashToken(token);
  const record = await prisma.accountActionToken.findUnique({ where: { tokenHash: digest }, select: { userId: true } });
  if (!record) throw new AppError("Invalid or expired link", 400);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${record.userId} FOR UPDATE`;
    const consumed = await tx.accountActionToken.updateMany({ where: { tokenHash: digest, kind: "VERIFY", consumedAt: null,
      expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
    if (consumed.count !== 1) throw new AppError("Invalid or expired link", 400);
    await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
    await tx.accountActionToken.updateMany({ where: { userId: record.userId, kind: "VERIFY", consumedAt: null }, data: { consumedAt: new Date() } });
  });
}

export async function resetPassword(token: string, password: string) {
  const digest = hashToken(token);
  const record = await prisma.accountActionToken.findUnique({ where: { tokenHash: digest }, select: { userId: true } });
  if (!record) throw new AppError("Invalid or expired link", 400);
  const hashed = await bcrypt.hash(password, 10);
  let email = "";
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${record.userId} FOR UPDATE`;
    const consumed = await tx.accountActionToken.updateMany({ where: { tokenHash: digest, kind: "RESET", consumedAt: null,
      expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
    if (consumed.count !== 1) throw new AppError("Invalid or expired link", 400);
    const user = await tx.user.update({ where: { id: record.userId }, data: { password: hashed } });
    email = user.email;
    await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.accountActionToken.updateMany({ where: { userId: record.userId, kind: "RESET", consumedAt: null }, data: { consumedAt: new Date() } });
  });
  await sendAccountMail(email, "changed").catch(() => console.error("Password notification delivery failed"));
}

export async function changePassword(userId: string, currentPassword: string, password: string) {
  const hashed = await bcrypt.hash(password, 10);
  let email = "";
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await bcrypt.compare(currentPassword, user.password))) throw new AppError("Current password is incorrect", 400);
    await tx.user.update({ where: { id: userId }, data: { password: hashed } });
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.accountActionToken.updateMany({ where: { userId, kind: "RESET", consumedAt: null }, data: { consumedAt: new Date() } });
    email = user.email;
  });
  await sendAccountMail(email, "changed").catch(() => console.error("Password notification delivery failed"));
}
