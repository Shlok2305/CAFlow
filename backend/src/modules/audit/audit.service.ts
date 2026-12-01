import type { Request } from "express";
import prisma from "../../lib/prisma.js";
import type { Prisma } from "../../generated/prisma/client.js";

type Database = Prisma.TransactionClient | typeof prisma;
export async function recordAudit(db: Database, req: Request, input: { businessId: string; action: string; entityType: string; entityId: string; metadata?: Record<string, string | number | boolean> }) {
  await db.auditLog.create({ data: { businessId: input.businessId, actorId: req.auth?.user.id ?? null,
    action: input.action, entityType: input.entityType, entityId: input.entityId, requestId: req.requestId ?? "internal",
    metadata: input.metadata ?? {} } });
}
