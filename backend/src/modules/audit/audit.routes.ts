import { Router } from "express";
import { z } from "zod";
import prisma from "../../lib/prisma.js";
import { readAccess } from "../commerce/commerce.http.js";

export function createAuditRouter() {
  const router = Router();
  router.get("/:businessId/audit-logs", ...readAccess("viewAudit"), async (req, res) => {
    const query = z.object({ page: z.coerce.number().int().min(1).default(1), search: z.string().trim().max(100).optional() }).parse(req.query);
    const where = { businessId: req.businessAccess!.id, ...(query.search ? { OR: [
      { action: { contains: query.search, mode: "insensitive" as const } },
      { entityType: { contains: query.search, mode: "insensitive" as const } },
      { entityId: { contains: query.search } },
    ] } : {}) };
    const [items, total] = await prisma.$transaction([
      prisma.auditLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (query.page - 1) * 25, take: 25,
        select: { id: true, actorId: true, action: true, entityType: true, entityId: true, requestId: true, metadata: true, createdAt: true } }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ success: true, data: { items, total, page: query.page, pages: Math.ceil(total / 25) } });
  });
  return router;
}
