import { Router } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { includes, pageArgs, paginated, readAccess, scope, writeAccess } from "./commerce.http.js";
import { contactInput, contactPatch, contactQuery, recordId } from "./commerce.validation.js";

export function createContactsRouter() {
  const router = Router();
  for (const kind of ["customers", "suppliers"] as const) {
    const customer = kind === "customers";
    const path = "/:businessId/" + kind;
    const read = readAccess(customer ? "view" : "readPurchases");
    const write = writeAccess(customer ? "manageCustomers" : "managePurchases");

    router.get(path, ...read, async (req, res) => {
      const query = contactQuery.parse(req.query);
      const term = query.q ? includes(query.q) : undefined;
      const where = {
        ...scope(req), active: query.active === "all" ? undefined : query.active === "true",
        OR: term ? [{ name: term }, { email: term }, { phone: term }, { gstNumber: term }] : undefined,
      };
      const orderBy = [{ name: "asc" }, { id: "asc" }] satisfies Prisma.CustomerOrderByWithRelationInput[];
      const [data, total] = customer ? await prisma.$transaction([
        prisma.customer.findMany({ where, orderBy, ...pageArgs(query) }), prisma.customer.count({ where }),
      ]) : await prisma.$transaction([
        prisma.supplier.findMany({ where, orderBy, ...pageArgs(query) }), prisma.supplier.count({ where }),
      ]);
      paginated(res, data, total, query);
    });

    router.post(path, ...write, async (req, res) => {
      const input = contactInput.parse(req.body);
      const data = await prisma.$transaction(async tx => {
        const target = scope(req);
        const business = await tx.business.findFirst({
          where: { id: target.businessId, ...target.business }, select: { id: true },
        });
        if (!business) throw new AppError("Business not found", 404);
        const values = { ...input, businessId: business.id };
        return customer ? tx.customer.create({ data: values }) : tx.supplier.create({ data: values });
      });
      res.status(201).json({ success: true, data });
    });

    router.get(path + "/:recordId", ...read, async (req, res) => {
      const where = { ...scope(req), id: recordId.parse(req.params.recordId) };
      const data = customer ? await prisma.customer.findFirst({ where }) : await prisma.supplier.findFirst({ where });
      if (!data) throw new AppError("Contact not found", 404);
      res.json({ success: true, data });
    });

    router.patch(path + "/:recordId", ...write, async (req, res) => {
      const where = { ...scope(req), id: recordId.parse(req.params.recordId), active: true };
      const input = contactPatch.parse(req.body);
      const [data] = customer ? await prisma.customer.updateManyAndReturn({ where, data: input })
        : await prisma.supplier.updateManyAndReturn({ where, data: input });
      if (!data) throw new AppError("Active contact not found", 404);
      res.json({ success: true, data });
    });

    router.delete(path + "/:recordId", ...write, async (req, res) => {
      const where = { ...scope(req), id: recordId.parse(req.params.recordId) };
      const update = { active: false };
      const [data] = customer ? await prisma.customer.updateManyAndReturn({ where, data: update })
        : await prisma.supplier.updateManyAndReturn({ where, data: update });
      if (!data) throw new AppError("Contact not found", 404);
      res.json({ success: true, data });
    });
  }
  return router;
}
