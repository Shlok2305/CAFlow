import { Router, type Request } from "express";
import { z } from "zod";
import { CustomerPaymentMethod, Prisma, type DocumentStatus } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readAccess, scope, writeAccess } from "./commerce.http.js";
import { documentAction, recordId } from "./commerce.validation.js";
import { dateOnly } from "./documents.service.js";

import { PaymentDecimal as Decimal, paymentAmounts } from "./paymentAmounts.js";
const paymentInput = z.strictObject({
  requestId: z.uuid(),
  amount: z.string().trim().regex(/^\d{1,16}(?:\.\d{1,2})?$/, "Use a decimal amount with up to two decimal places")
    .transform(value => new Decimal(value)).refine(value => value.gt(0), "Amount must be positive"),
  date: z.iso.date().refine(value => !value.startsWith("0000-"), "Enter a valid payment date")
    .transform(value => new Date(value + "T00:00:00.000Z")),
  paymentMethod: z.enum(CustomerPaymentMethod),
  reference: z.string().trim().min(1).max(120).optional(),
  notes: z.string().trim().min(1).max(2000).optional(),
});
const paymentSelect = {
  id: true, amount: true, date: true, paymentMethod: true, reference: true, notes: true,
  createdAt: true, cancelledAt: true, createdBy: { select: { id: true, name: true } },
} satisfies Prisma.CustomerPaymentSelect;
type Tx = Prisma.TransactionClient;
type Document = "sales" | "purchases";

function documentScope(req: Request) {
  return { ...scope(req), id: recordId.parse(req.params.recordId) };
}

const documentSelect = { id: true, businessId: true, status: true, total: true } as const;
type PayableDocument = { id: string; businessId: string; status: DocumentStatus; total: Prisma.Decimal };

async function findDocument(tx: Tx, req: Request, purchase: boolean) {
  const query = { where: documentScope(req), select: documentSelect };
  const entry = purchase ? await tx.purchase.findFirst(query) : await tx.salesInvoice.findFirst(query);
  if (!entry) throw new AppError("Document not found", 404);
  return entry;
}

async function lockDocument(tx: Tx, req: Request, purchase: boolean) {
  const { id, businessId } = documentScope(req);
  const { userId, allowedRoles } = req.businessAccess!;
  // Document cancellation acquires the same row lock via its status update.
  const table = purchase ? Prisma.sql`"Purchase"` : Prisma.sql`"SalesInvoice"`;
  const [entry] = await tx.$queryRaw<PayableDocument[]>`
    SELECT i.id, i."businessId", i.status, i.total FROM ${table} i
    WHERE i.id = ${id} AND i."businessId" = ${businessId}
      AND EXISTS (
        SELECT 1 FROM "BusinessMember" m
        WHERE m."businessId" = i."businessId" AND m."userId" = ${userId}
          AND m.role IN (${Prisma.join(allowedRoles.map(role => Prisma.sql`${role}::"BusinessRole"`))})
      )
    FOR UPDATE OF i
  `;
  if (!entry) throw new AppError("Document not found", 404);
  return entry;
}

function registerPaymentRoutes(router: Router, kind: Document) {
  const purchase = kind === "purchases";
  const read = readAccess(purchase ? "readPurchases" : "view");
  const path = `/:businessId/${kind}/:recordId/payments`;

  router.get(path, ...read, async (req, res) => {
    const data = await prisma.$transaction(async tx => {
      const entry = await findDocument(tx, req, purchase);
      const options = {
        select: paymentSelect, orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      } satisfies Prisma.CustomerPaymentFindManyArgs;
      const payments = purchase
        ? await tx.supplierPayment.findMany({ ...options, where: { businessId: entry.businessId, purchaseId: entry.id } })
        : await tx.customerPayment.findMany({ ...options, where: { businessId: entry.businessId, invoiceId: entry.id } });
      const paid = payments.reduce((sum, payment) =>
        payment.cancelledAt ? sum : sum.plus(payment.amount), new Decimal(0));
      const balance = paymentAmounts(entry.status === "POSTED" ? entry.total : null, paid);
      const paymentStatus = entry.status !== "POSTED" ? "UNPAID"
        : paid.eq(entry.total) ? "PAID" : paid.isZero() ? "UNPAID" : "PARTIALLY_PAID";
      return { ...balance, paymentStatus, payments: payments.map(dateOnly) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    res.json({ success: true, data });
  });

  router.post(path, ...writeAccess(purchase ? "managePurchases" : "recordCustomerPayments"), async (req, res) => {
    const data = paymentInput.parse(req.body);
    const { payment, replay } = await prisma.$transaction(async tx => {
      const entry = await lockDocument(tx, req, purchase);
      const invoice = { businessId: entry.businessId, invoiceId: entry.id };
      const order = { businessId: entry.businessId, purchaseId: entry.id };
      const existing = purchase
        ? await tx.supplierPayment.findUnique({
          where: { businessId_purchaseId_requestId: { ...order, requestId: data.requestId } }, select: paymentSelect,
        })
        : await tx.customerPayment.findUnique({
          where: { businessId_invoiceId_requestId: { ...invoice, requestId: data.requestId } }, select: paymentSelect,
        });
      if (existing) {
        if (!existing.amount.eq(data.amount) || existing.date.getTime() !== data.date.getTime()
          || existing.paymentMethod !== data.paymentMethod || existing.reference !== (data.reference ?? null)
          || existing.notes !== (data.notes ?? null)) throw new AppError("Payment request was already used with different details", 409);
        return { payment: existing, replay: true };
      }
      if (entry.status !== "POSTED") throw new AppError("Only posted documents accept payments", 409);
      const previous = purchase
        ? await tx.supplierPayment.aggregate({ where: { ...order, cancelledAt: null }, _sum: { amount: true } })
        : await tx.customerPayment.aggregate({ where: { ...invoice, cancelledAt: null }, _sum: { amount: true } });
      if (data.amount.plus(previous._sum.amount ?? 0).gt(entry.total))
        throw new AppError("Payment exceeds the outstanding balance", 409);
      const input = { ...data, createdById: req.businessAccess!.userId };
      const payment = purchase
        ? await tx.supplierPayment.create({ data: { ...input, ...order }, select: paymentSelect })
        : await tx.customerPayment.create({ data: { ...input, ...invoice }, select: paymentSelect });
      await recordAudit(tx, req, { businessId: entry.businessId, action: purchase ? "supplier_payment.record" : "customer_payment.record", entityType: purchase ? "SupplierPayment" : "CustomerPayment", entityId: payment.id });
      return { payment, replay: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.status(replay ? 200 : 201).json({ success: true, data: dateOnly(payment) });
  });

  router.post(path + "/:paymentId/cancel", ...writeAccess(purchase ? "managePurchases" : "cancelCustomerPayments"), async (req, res) => {
    documentAction.parse(req.body);
    const id = recordId.parse(req.params.paymentId);
    const data = await prisma.$transaction(async tx => {
      const entry = await lockDocument(tx, req, purchase);
      const invoice = { id, businessId: entry.businessId, invoiceId: entry.id };
      const order = { id, businessId: entry.businessId, purchaseId: entry.id };
      const update = { data: { cancelledAt: new Date() }, select: paymentSelect };
      const [updated] = purchase
        ? await tx.supplierPayment.updateManyAndReturn({ ...update, where: { ...order, cancelledAt: null } })
        : await tx.customerPayment.updateManyAndReturn({ ...update, where: { ...invoice, cancelledAt: null } });
      const payment = updated ?? (purchase
        ? await tx.supplierPayment.findFirst({ where: order, select: paymentSelect })
        : await tx.customerPayment.findFirst({ where: invoice, select: paymentSelect }));
      if (!payment) throw new AppError("Payment not found", 404);
      if (updated) await recordAudit(tx, req, { businessId: entry.businessId, action: purchase ? "supplier_payment.cancel" : "customer_payment.cancel", entityType: purchase ? "SupplierPayment" : "CustomerPayment", entityId: payment.id });
      return dateOnly(payment);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.json({ success: true, data });
  });

  async function contactBalance(req: Request, contactId?: string) {
    return prisma.$transaction(async tx => {
      const target = scope(req);
      if (contactId) {
        const lookup = { where: { ...target, id: contactId }, select: { id: true } };
        const contact = purchase ? await tx.supplier.findFirst(lookup) : await tx.customer.findFirst(lookup);
        if (!contact) throw new AppError("Contact not found", 404);
      }
      const posted = { ...target, status: "POSTED" as const };
      const active = { businessId: target.businessId, cancelledAt: null };
      if (purchase) {
        const where = { ...posted, supplierId: contactId };
        const orders = await tx.purchase.aggregate({ where, _sum: { total: true } });
        const payments = await tx.supplierPayment.aggregate({
          where: { ...active, purchase: where }, _sum: { amount: true },
        });
        return paymentAmounts(orders._sum.total, payments._sum.amount);
      }
      const where = { ...posted, customerId: contactId ?? { not: null } };
      const invoices = await tx.salesInvoice.aggregate({ where, _sum: { total: true } });
      const payments = await tx.customerPayment.aggregate({
        where: { ...active, invoice: where }, _sum: { amount: true },
      });
      return paymentAmounts(invoices._sum.total, payments._sum.amount);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  router.get(`/:businessId/${purchase ? "suppliers" : "customers"}/:recordId/balance`, ...read, async (req, res) => {
    res.json({ success: true, data: await contactBalance(req, recordId.parse(req.params.recordId)) });
  });
  router.get(`/:businessId/${purchase ? "supplier" : "customer"}-balances/summary`, ...read, async (req, res) => {
    res.json({ success: true, data: await contactBalance(req) });
  });
}

export function createPaymentsRouter() {
  const router = Router();
  registerPaymentRoutes(router, "sales");
  registerPaymentRoutes(router, "purchases");
  return router;
}
