import type { RequestHandler } from "express";
import type { BusinessRole } from "../generated/prisma/client.js";
import prisma from "../lib/prisma.js";
import { businessIdSchema } from "../modules/business/business.validation.js";
import { AppError } from "./errorHandler.js";

const managers: BusinessRole[] = ["OWNER", "ADMIN"];
export const businessPermissions = {
  view: ["OWNER", "ADMIN", "EMPLOYEE", "ACCOUNTANT"] as BusinessRole[],
  edit: managers,
  listMembers: managers,
  manageTeam: managers,
  viewAudit: managers,
  manageCatalogue: ["OWNER", "ADMIN", "EMPLOYEE"] as BusinessRole[],
  viewInventoryCost: ["OWNER", "ADMIN", "ACCOUNTANT"] as BusinessRole[],
  editInventoryCost: managers,
  manageCustomers: ["OWNER", "ADMIN", "EMPLOYEE"] as BusinessRole[],
  readPurchases: ["OWNER", "ADMIN", "ACCOUNTANT"] as BusinessRole[],
  managePurchases: managers,
  manageSales: ["OWNER", "ADMIN", "EMPLOYEE"] as BusinessRole[],
  cancelSales: managers,
  readExpenses: ["OWNER", "ADMIN", "ACCOUNTANT"] as BusinessRole[],
  manageExpenses: managers,
  viewFinancialOverview: ["OWNER", "ADMIN", "ACCOUNTANT"] as BusinessRole[],
  viewAssistant: ["OWNER", "ADMIN", "ACCOUNTANT"] as BusinessRole[],
  manageCompliance: ["OWNER", "ADMIN", "ACCOUNTANT"] as BusinessRole[],
  recordCustomerPayments: ["OWNER", "ADMIN", "EMPLOYEE"] as BusinessRole[],
  cancelCustomerPayments: managers,
};
type Permission = keyof typeof businessPermissions;
type BusinessAccess = { id: string; userId: string; role: BusinessRole; allowedRoles: BusinessRole[] };

declare global {
  namespace Express {
    interface Request {
      businessAccess?: BusinessAccess;
    }
  }
}

export function requireBusinessPermission(permission: Permission): RequestHandler {
  return async (req, _res, next) => {
    const id = businessIdSchema.parse(req.params.businessId);
    const userId = req.auth!.user.id;
    const membership = await prisma.businessMember.findUnique({
      where: { userId_businessId: { userId, businessId: id } },
      select: { role: true },
    });
    if (!membership) throw new AppError("Business not found", 404);
    const allowedRoles = businessPermissions[permission];
    if (!allowedRoles.includes(membership.role)) throw new AppError("Permission denied", 403);
    req.businessAccess = { id, userId, role: membership.role, allowedRoles };
    next();
  };
}
