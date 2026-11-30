import type { Request, Response } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";
import { requireBusinessPermission } from "../../middleware/businessAccess.js";

type Permission = Parameters<typeof requireBusinessPermission>[0];
export const readAccess = (permission: Permission) => [authenticate, requireBusinessPermission(permission)];
export const writeAccess = (permission: Permission) => [authenticate, trustedOrigin(), requireBusinessPermission(permission)];

export function scope(req: Request) {
  const { id: businessId, userId, allowedRoles } = req.businessAccess!;
  return { businessId, business: { members: { some: { userId, role: { in: allowedRoles } } } } };
}

type Page = { page: number; pageSize: number };
export const pageArgs = ({ page, pageSize }: Page) => ({ skip: (page - 1) * pageSize, take: pageSize });
export const includes = (contains: string) => ({ contains, mode: "insensitive" as const });
export function paginated(res: Response, data: unknown[], total: number, { page, pageSize }: Page) {
  res.json({ success: true, data, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
}
