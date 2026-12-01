import { Router } from "express";
import type { Request } from "express";
import prisma from "../../lib/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireBusinessPermission } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";
import { businessProfile, businessUpdate, gstProfileKeys, validateGstProfile } from "./business.validation.js";
import { gstStateName } from "../commerce/gst.validation.js";
import { recordAudit } from "../audit/audit.service.js";

function gstState<T extends { gstStateCode: string | null }>(business: T) {
  return { ...business, gstState: gstStateName(business.gstStateCode) };
}

function businessScope(req: Request) {
  const { id, userId, allowedRoles } = req.businessAccess!;
  return { id, members: { some: { userId, role: { in: allowedRoles } } } };
}

export function createBusinessRouter() {
  const router = Router();
  router.use(authenticate, trustedOrigin());

  router.post("/", async (req, res) => {
    const profile = businessProfile.parse(req.body);
    validateGstProfile(profile);
    const userId = req.auth!.user.id;
    const business = await prisma.$transaction(async tx => {
      const created = await tx.business.create({ data: profile });
      await tx.businessMember.create({ data: { businessId: created.id, userId, role: "OWNER" } });
      return created;
    });
    res.status(201).json({ success: true, data: { ...gstState(business), role: "OWNER" } });
  });

  router.get("/", async (req, res) => {
    const memberships = await prisma.businessMember.findMany({
      where: { userId: req.auth!.user.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { role: true, business: { select: { id: true, name: true, businessType: true } } },
    });
    res.json({ success: true, data: memberships.map(({ business, role }) => ({ ...business, role })) });
  });

  router.get("/:businessId", requireBusinessPermission("view"), async (req, res) => {
    const business = await prisma.business.findUnique({ where: businessScope(req) });
    if (!business) throw new AppError("Business not found", 404);
    res.json({ success: true, data: { ...gstState(business), role: req.businessAccess!.role } });
  });

  router.patch("/:businessId", requireBusinessPermission("edit"), async (req, res) => {
    const profile = businessUpdate.parse(req.body);
    const where = businessScope(req);
    const touchesGst = gstProfileKeys.some(key => key in profile);
    const business = await (touchesGst ? prisma.$transaction(async tx => {
      const existing = await tx.business.findUniqueOrThrow({ where });
      validateGstProfile({ ...existing, ...profile });
      const updated = await tx.business.update({ where, data: profile });
      await recordAudit(tx, req, { businessId: updated.id, action: "business.update", entityType: "Business", entityId: updated.id, metadata: { gstChanged: true } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
      : prisma.$transaction(async tx => {
        const updated = await tx.business.update({ where, data: profile });
        await recordAudit(tx, req, { businessId: updated.id, action: "business.update", entityType: "Business", entityId: updated.id });
        return updated;
      })).catch(error => {
      if (error?.code === "P2025") throw new AppError("Business not found", 404);
      if (error?.code === "P2034") throw new AppError("Business profile changed. Refresh and retry.", 409);
      throw error;
    });
    res.json({ success: true, data: { ...gstState(business), role: req.businessAccess!.role } });
  });

  router.get("/:businessId/members", requireBusinessPermission("listMembers"), async (req, res) => {
    const business = await prisma.business.findUnique({
      where: businessScope(req),
      select: {
        members: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    if (!business) throw new AppError("Business not found", 404);
    res.json({ success: true, data: business.members });
  });

  return router;
}
