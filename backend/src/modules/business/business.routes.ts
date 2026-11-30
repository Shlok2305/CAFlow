import { Router } from "express";
import type { Request } from "express";
import prisma from "../../lib/prisma.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireBusinessPermission } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";
import { businessProfile, businessUpdate } from "./business.validation.js";

function businessScope(req: Request) {
  const { id, userId, allowedRoles } = req.businessAccess!;
  return { id, members: { some: { userId, role: { in: allowedRoles } } } };
}

export function createBusinessRouter() {
  const router = Router();
  router.use(authenticate, trustedOrigin());

  router.post("/", async (req, res) => {
    const profile = businessProfile.parse(req.body);
    const userId = req.auth!.user.id;
    const business = await prisma.$transaction(async tx => {
      const created = await tx.business.create({ data: profile });
      await tx.businessMember.create({ data: { businessId: created.id, userId, role: "OWNER" } });
      return created;
    });
    res.status(201).json({ success: true, data: { ...business, role: "OWNER" } });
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
    res.json({ success: true, data: { ...business, role: req.businessAccess!.role } });
  });

  router.patch("/:businessId", requireBusinessPermission("edit"), async (req, res) => {
    const profile = businessUpdate.parse(req.body);
    const business = await prisma.business.update({
      where: businessScope(req),
      data: profile,
    }).catch(error => {
      if (error?.code === "P2025") throw new AppError("Business not found", 404);
      throw error;
    });
    res.json({ success: true, data: { ...business, role: req.businessAccess!.role } });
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
