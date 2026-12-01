import { createHash, randomBytes } from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { rateStore } from "../../security/production.js";
import prisma from "../../lib/prisma.js";
import type { BusinessRole, Prisma } from "../../generated/prisma/client.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireBusinessPermission } from "../../middleware/businessAccess.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendInvitationMail } from "../auth/mail.js";
import { recordAudit } from "../audit/audit.service.js";

const idSchema = z.uuid();
const emailSchema = z.string().trim().toLowerCase().email().max(255);
const roleSchema = z.enum(["ADMIN", "EMPLOYEE", "ACCOUNTANT"]);
const inviteSchema = z.object({ email: emailSchema, role: roleSchema }).strict();
const roleUpdateSchema = z.object({ role: roleSchema }).strict();
const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const expiresAt = () => new Date(Date.now() + 7 * 24 * 60 * 60_000);
const newToken = () => randomBytes(32).toString("base64url");

function canManage(actor: BusinessRole, target: BusinessRole) {
  return actor === "OWNER" ? target !== "OWNER" : actor === "ADMIN" && (target === "EMPLOYEE" || target === "ACCOUNTANT");
}
async function currentActor(tx: Prisma.TransactionClient, businessId: string, userId: string) {
  const membership = await tx.businessMember.findUnique({ where: { userId_businessId: { userId, businessId } } });
  if (!membership || !["OWNER", "ADMIN"].includes(membership.role)) throw new AppError("Permission denied", 403);
  return membership;
}
async function invite(tx: Prisma.TransactionClient, req: Request, businessId: string, userId: string, email: string, role: BusinessRole) {
  await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE "businessId" = ${businessId} AND "userId" = ${userId} FOR UPDATE`;
  const actor = await currentActor(tx, businessId, userId);
  if (!canManage(actor.role, role)) throw new AppError("Permission denied", 403);
  const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
  if (existing && await tx.businessMember.findUnique({ where: { userId_businessId: { userId: existing.id, businessId } } })) {
    throw new AppError("User is already a member", 409);
  }
  const token = newToken();
  const row = await tx.businessInvitation.upsert({ where: { businessId_email: { businessId, email } },
    create: { businessId, email, role, invitedById: userId, tokenHash: tokenHash(token), expiresAt: expiresAt() },
    update: { role, invitedById: userId, tokenHash: tokenHash(token), expiresAt: expiresAt(), acceptedAt: null, revokedAt: null },
    select: { id: true, email: true, role: true, expiresAt: true, createdAt: true } });
  await recordAudit(tx, req, { businessId, action: "invitation.issue", entityType: "BusinessInvitation", entityId: row.id, metadata: { role } });
  return { row, token };
}

export function createTeamRouter() {
  const router = Router();
  router.use(authenticate, trustedOrigin());
  const inviteLimit = rateLimit({ windowMs: 60 * 60_000, limit: 20, store: rateStore("team-invites"), standardHeaders: "draft-7", legacyHeaders: false });
  router.get("/:businessId/team/members", requireBusinessPermission("listMembers"), async (req, res) => {
    const rows = await prisma.businessMember.findMany({ where: { businessId: req.businessAccess!.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } } });
    res.json({ success: true, data: rows });
  });
  router.get("/:businessId/team/invitations", requireBusinessPermission("listMembers"), async (req, res) => {
    const rows = await prisma.businessInvitation.findMany({ where: { businessId: req.businessAccess!.id, acceptedAt: null, revokedAt: null },
      orderBy: { createdAt: "desc" }, select: { id: true, email: true, role: true, expiresAt: true, createdAt: true } });
    res.json({ success: true, data: rows });
  });
  router.post("/:businessId/team/invitations", requireBusinessPermission("manageTeam"), inviteLimit, async (req, res) => {
    const { email, role } = inviteSchema.parse(req.body);
    const businessId = req.businessAccess!.id;
    const { row, token } = await prisma.$transaction(tx => invite(tx, req, businessId, req.auth!.user.id, email, role));
    const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { name: true } });
    await sendInvitationMail(email, business.name, token);
    res.status(201).json({ success: true, data: row });
  });
  router.post("/:businessId/team/invitations/:invitationId/resend", requireBusinessPermission("manageTeam"), inviteLimit, async (req, res) => {
    const invitationId = idSchema.parse(req.params.invitationId);
    const businessId = req.businessAccess!.id;
    const token = newToken();
    const row = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE "businessId" = ${businessId} AND "userId" = ${req.auth!.user.id} FOR UPDATE`;
      const actor = await currentActor(tx, businessId, req.auth!.user.id);
      const current = await tx.businessInvitation.findFirst({ where: { id: invitationId, businessId, acceptedAt: null, revokedAt: null } });
      if (!current) throw new AppError("Invitation not found", 404);
      if (!canManage(actor.role, current.role)) throw new AppError("Permission denied", 403);
      const updated = await tx.businessInvitation.update({ where: { id: invitationId }, data: { tokenHash: tokenHash(token), expiresAt: expiresAt(), invitedById: actor.userId },
        select: { id: true, email: true, role: true, expiresAt: true, createdAt: true } });
      await recordAudit(tx, req, { businessId, action: "invitation.resend", entityType: "BusinessInvitation", entityId: updated.id });
      return updated;
    });
    const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { name: true } });
    await sendInvitationMail(row.email, business.name, token);
    res.json({ success: true, data: row });
  });
  router.delete("/:businessId/team/invitations/:invitationId", requireBusinessPermission("manageTeam"), async (req, res) => {
    const invitationId = idSchema.parse(req.params.invitationId);
    const businessId = req.businessAccess!.id;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE "businessId" = ${businessId} AND "userId" = ${req.auth!.user.id} FOR UPDATE`;
      const actor = await currentActor(tx, businessId, req.auth!.user.id);
      const current = await tx.businessInvitation.findFirst({ where: { id: invitationId, businessId, acceptedAt: null, revokedAt: null } });
      if (!current) throw new AppError("Invitation not found", 404);
      if (!canManage(actor.role, current.role)) throw new AppError("Permission denied", 403);
      await tx.businessInvitation.update({ where: { id: invitationId }, data: { revokedAt: new Date() } });
      await recordAudit(tx, req, { businessId, action: "invitation.revoke", entityType: "BusinessInvitation", entityId: invitationId });
    });
    res.json({ success: true });
  });
  router.patch("/:businessId/team/members/:memberId", requireBusinessPermission("manageTeam"), async (req, res) => {
    const memberId = idSchema.parse(req.params.memberId);
    const { role } = roleUpdateSchema.parse(req.body);
    const businessId = req.businessAccess!.id;
    const row = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE "businessId" = ${businessId} AND "userId" = ${req.auth!.user.id} FOR UPDATE`;
      const actor = await currentActor(tx, businessId, req.auth!.user.id);
      await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE id = ${memberId} AND "businessId" = ${businessId} FOR UPDATE`;
      const target = await tx.businessMember.findFirst({ where: { id: memberId, businessId } });
      if (!target) throw new AppError("Member not found", 404);
      if (target.userId === actor.userId || !canManage(actor.role, target.role) || !canManage(actor.role, role)) throw new AppError("Permission denied", 403);
      const updated = await tx.businessMember.update({ where: { id: memberId }, data: { role },
        select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } } });
      await recordAudit(tx, req, { businessId, action: "member.role_change", entityType: "BusinessMember", entityId: memberId, metadata: { role } });
      return updated;
    });
    res.json({ success: true, data: row });
  });
  router.delete("/:businessId/team/members/:memberId", requireBusinessPermission("manageTeam"), async (req, res) => {
    const memberId = idSchema.parse(req.params.memberId);
    const businessId = req.businessAccess!.id;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE "businessId" = ${businessId} AND "userId" = ${req.auth!.user.id} FOR UPDATE`;
      const actor = await currentActor(tx, businessId, req.auth!.user.id);
      await tx.$queryRaw`SELECT id FROM "BusinessMember" WHERE id = ${memberId} AND "businessId" = ${businessId} FOR UPDATE`;
      const target = await tx.businessMember.findFirst({ where: { id: memberId, businessId } });
      if (!target) throw new AppError("Member not found", 404);
      if (target.userId === actor.userId || !canManage(actor.role, target.role)) throw new AppError("Permission denied", 403);
      await tx.businessMember.delete({ where: { id: memberId } });
      await recordAudit(tx, req, { businessId, action: "member.remove", entityType: "BusinessMember", entityId: memberId });
    });
    res.json({ success: true });
  });
  return router;
}

export function createInvitationRouter() {
  const router = Router();
  router.use(authenticate, trustedOrigin());
  router.post("/accept", async (req, res) => {
    const { token } = tokenSchema.parse(req.body);
    const digest = tokenHash(token);
    const current = await prisma.businessInvitation.findUnique({ where: { tokenHash: digest }, select: { id: true } });
    if (!current) throw new AppError("Invalid or expired invitation", 400);
    const user = req.auth!.user;
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "BusinessInvitation" WHERE id = ${current.id} FOR UPDATE`;
      const row = await tx.businessInvitation.findUniqueOrThrow({ where: { id: current.id } });
      if (row.tokenHash !== digest || row.acceptedAt || row.revokedAt || row.expiresAt <= new Date() || row.email !== user.email) throw new AppError("Invalid or expired invitation", 400);
      const inviter = await tx.businessMember.findUnique({ where: { userId_businessId: { userId: row.invitedById, businessId: row.businessId } } });
      if (!inviter || !canManage(inviter.role, row.role)) throw new AppError("Invitation is no longer authorized", 403);
      if (await tx.businessMember.findUnique({ where: { userId_businessId: { userId: user.id, businessId: row.businessId } } })) throw new AppError("Already a member", 409);
      const member = await tx.businessMember.create({ data: { userId: user.id, businessId: row.businessId, role: row.role } });
      await tx.businessInvitation.update({ where: { id: row.id }, data: { acceptedAt: new Date() } });
      await recordAudit(tx, req, { businessId: row.businessId, action: "invitation.accept", entityType: "BusinessInvitation", entityId: row.id });
      return member;
    });
    res.json({ success: true, data: { businessId: result.businessId, role: result.role } });
  });
  return router;
}
