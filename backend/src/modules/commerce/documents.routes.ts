import { Router, type Request } from "express";
import { Prisma, type DocumentStatus } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { businessPermissions } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";
import { includes, pageArgs, paginated, readAccess, scope, writeAccess } from "./commerce.http.js";
import { documentAction, documentQuery, purchaseInput, purchasePatch, recordId, saleInput, salePatch } from "./commerce.validation.js";
import {
  dateOnly, documentSelect, documentTransaction, moveDocumentStock, newDocumentNumber, partySnapshot,
  prepareItems, purchaseSelect, salesSelect, type DocumentKind,
} from "./documents.service.js";

type DocumentTx = Prisma.TransactionClient;
const documentDate = (date: string) => new Date(date + "T00:00:00.000Z");

function whereDocument(req: Request) {
  return { ...scope(req), id: recordId.parse(req.params.recordId) };
}

async function findDocument(tx: DocumentTx, req: Request, kind: DocumentKind) {
  const where = whereDocument(req);
  const data = kind === "purchase" ? await tx.purchase.findFirst({ where, select: purchaseSelect })
    : await tx.salesInvoice.findFirst({ where, select: salesSelect });
  if (!data) throw new AppError("Document not found", 404);
  return data;
}

async function claimDocument(tx: DocumentTx, req: Request, kind: DocumentKind,
  from: DocumentStatus, data: { status: DocumentStatus; postedAt?: Date; cancelledAt?: Date }) {
  const where = { ...whereDocument(req), status: from };
  const { count } = kind === "purchase" ? await tx.purchase.updateMany({ where, data })
    : await tx.salesInvoice.updateMany({ where, data });
  if (!count) {
    await findDocument(tx, req, kind);
    throw new AppError("Document status changed or does not allow this action", 409);
  }
}

async function createDraft(tx: DocumentTx, req: Request, kind: DocumentKind) {
  const input = kind === "purchase" ? purchaseInput.parse(req.body) : saleInput.parse(req.body);
  const target = scope(req);
  const business = await tx.business.findFirst({
    where: { id: target.businessId, ...target.business }, select: { id: true },
  });
  if (!business) throw new AppError("Business not found", 404);
  const { amounts, items } = await prepareItems(tx, business.id, input.items);
  const common = {
    businessId: business.id,
    date: documentDate(input.date),
    notes: input.notes,
    number: input.number ?? newDocumentNumber(kind),
    ...amounts,
    items: { create: items },
  };
  if ("supplierId" in input) {
    const { supplierId } = input;
    const partyName = (await partySnapshot(tx, kind, business.id, supplierId))!;
    return tx.purchase.create({
      data: { ...common, supplierId, partyName },
      select: purchaseSelect,
    });
  }
  const { customerId } = input;
  const partyName = await partySnapshot(tx, kind, business.id, customerId ?? null);
  return tx.salesInvoice.create({
    data: { ...common, customerId, partyName },
    select: salesSelect,
  });
}

async function editDraft(tx: DocumentTx, req: Request, kind: DocumentKind) {
  const where = whereDocument(req);
  const input = kind === "purchase" ? purchasePatch.parse(req.body) : salePatch.parse(req.body);
  // Take the document row lock before editing its line items or totals.
  await claimDocument(tx, req, kind, "DRAFT", { status: "DRAFT" });
  const prepared = input.items === undefined ? undefined : await prepareItems(tx, where.businessId, input.items);
  const common = {
    number: input.number,
    date: input.date ? documentDate(input.date) : undefined,
    notes: input.notes,
    ...prepared?.amounts,
    items: prepared ? { deleteMany: {}, create: prepared.items } : undefined,
  };
  if (kind === "purchase") {
    const supplierId = "supplierId" in input ? input.supplierId : undefined;
    const partyName = supplierId === undefined ? undefined : (await partySnapshot(tx, kind, where.businessId, supplierId))!;
    return tx.purchase.update({ where, data: { ...common, supplierId, partyName }, select: purchaseSelect });
  }
  const customerId = "customerId" in input ? input.customerId : undefined;
  const partyName = customerId === undefined ? undefined : await partySnapshot(tx, kind, where.businessId, customerId);
  return tx.salesInvoice.update({ where, data: { ...common, customerId, partyName }, select: salesSelect });
}

async function transition(tx: DocumentTx, req: Request, kind: DocumentKind, action: "post" | "cancel") {
  const { id: businessId, userId } = req.businessAccess!;
  if (action === "post") {
    await claimDocument(tx, req, kind, "DRAFT", { status: "POSTED", postedAt: new Date() });
    const document = await findDocument(tx, req, kind);
    await moveDocumentStock(tx, kind, "post", businessId, userId, document);
    return document;
  }
  const previous = await findDocument(tx, req, kind);
  if (previous.status === "CANCELLED") throw new AppError("Document is already cancelled", 409);
  await claimDocument(tx, req, kind, previous.status, { status: "CANCELLED", cancelledAt: new Date() });
  // Check after claiming the invoice row. Payment writes hold the same lock.
  const activePayment = kind === "sale"
    ? await tx.customerPayment.findFirst({
      where: { businessId, invoiceId: previous.id, cancelledAt: null }, select: { id: true },
    })
    : await tx.supplierPayment.findFirst({
      where: { businessId, purchaseId: previous.id, cancelledAt: null }, select: { id: true },
    });
  if (activePayment) throw new AppError(kind === "sale"
    ? "Cancel active customer payments before cancelling this invoice"
    : "Cancel active supplier payments before cancelling this purchase", 409);
  if (previous.status === "POSTED") await moveDocumentStock(tx, kind, "cancel", businessId, userId, previous);
  return findDocument(tx, req, kind);
}

export function createDocumentsRouter() {
  const router = Router();
  for (const kind of ["purchase", "sale"] as const) {
    const purchase = kind === "purchase";
    const path = purchase ? "/:businessId/purchases" : "/:businessId/sales";
    const read = readAccess(purchase ? "readPurchases" : "view");
    const write = writeAccess(purchase ? "managePurchases" : "manageSales");
    const cancel = writeAccess(purchase ? "managePurchases" : "cancelSales");

    router.get(path, ...read, async (req, res) => {
      const query = documentQuery.parse(req.query);
      const term = query.q ? includes(query.q) : undefined;
      const where = {
        ...scope(req), status: query.status,
        OR: term ? [{ number: term }, { partyName: term }] : undefined,
      };
      const orderBy = [{ date: "desc" }, { id: "desc" }] satisfies Prisma.PurchaseOrderByWithRelationInput[];
      const [data, total] = purchase ? await prisma.$transaction([
        prisma.purchase.findMany({ where, orderBy, select: { ...documentSelect, supplierId: true }, ...pageArgs(query) }),
        prisma.purchase.count({ where }),
      ]) : await prisma.$transaction([
        prisma.salesInvoice.findMany({ where, orderBy, select: { ...documentSelect, customerId: true }, ...pageArgs(query) }),
        prisma.salesInvoice.count({ where }),
      ]);
      paginated(res, data.map(dateOnly), total, query);
    });

    router.post(path, ...write, async (req, res) => {
      const data = await documentTransaction(() => prisma.$transaction(tx => createDraft(tx, req, kind)));
      res.status(201).json({ success: true, data: dateOnly(data) });
    });

    router.get(path + "/:recordId", ...read, async (req, res) => {
      res.json({ success: true, data: dateOnly(await findDocument(prisma, req, kind)) });
    });

    router.patch(path + "/:recordId", ...write, async (req, res) => {
      const data = await documentTransaction(() => prisma.$transaction(tx => editDraft(tx, req, kind)));
      res.json({ success: true, data: dateOnly(data) });
    });

    for (const action of ["post", "cancel"] as const) {
      router.post(path + "/:recordId/" + action, ...(action === "post" ? write : cancel), async (req, res) => {
        documentAction.parse(req.body);
        const data = await documentTransaction(() => prisma.$transaction(
          tx => transition(tx, req, kind, action),
          { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
        ));
        res.json({ success: true, data: dateOnly(data) });
      });
    }
  }

  router.get("/:businessId/transactions/summary", ...readAccess("view"), async (req, res) => {
    const target = scope(req);
    const posted = { ...target, status: "POSTED" as const };
    const access = req.businessAccess!;
    const sales = prisma.salesInvoice.aggregate({ where: posted, _sum: { total: true } });
    if (!businessPermissions.readPurchases.includes(access.role)) {
      res.json({ success: true, data: { salesTotal: (await sales)._sum.total?.toString() ?? "0" } });
      return;
    }
    const [salesTotal, purchases] = await prisma.$transaction([sales, prisma.purchase.aggregate({
      where: { ...posted, business: { members: { some: {
        userId: access.userId, role: { in: businessPermissions.readPurchases },
      } } } },
      _sum: { total: true },
    })]);
    res.json({ success: true, data: {
      salesTotal: salesTotal._sum.total?.toString() ?? "0", purchaseTotal: purchases._sum.total?.toString() ?? "0",
    } });
  });
  return router;
}
