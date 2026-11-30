import { Router, type Request } from "express";
import { z } from "zod";
import { CustomerPaymentMethod, Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readAccess, scope, writeAccess } from "./commerce.http.js";
import { documentAction, recordId } from "./commerce.validation.js";
import { dateOnly } from "./documents.service.js";

const Decimal = Prisma.Decimal.clone({ precision: 48 });
const read = readAccess("view");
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

function invoiceScope(req: Request) {
  return { ...scope(req), id: recordId.parse(req.params.recordId) };
}

async function invoice(tx: Tx, req: Request) {
  const entry = await tx.salesInvoice.findFirst({
    where: invoiceScope(req), select: { id: true, businessId: true, status: true, total: true },
  });
  if (!entry) throw new AppError("Invoice not found", 404);
  return entry;
}

async function lockInvoice(tx: Tx, req: Request) {
  const { id, businessId } = invoiceScope(req);
  const { userId, allowedRoles } = req.businessAccess!;
  // Every write locks the invoice before reading active payments. Cancelling the
  // invoice acquires this row lock through its conditional status update.
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT i.id FROM "SalesInvoice" i
    WHERE i.id = ${id} AND i."businessId" = ${businessId}
      AND EXISTS (
        SELECT 1 FROM "BusinessMember" m
        WHERE m."businessId" = i."businessId" AND m."userId" = ${userId}
          AND m.role IN (${Prisma.join(allowedRoles.map(role => Prisma.sql`${role}::"BusinessRole"`))})
      )
    FOR UPDATE OF i
  `;
  if (!locked.length) throw new AppError("Invoice not found", 404);
  return invoice(tx, req);
}

function totals(total: Prisma.Decimal | null, paid: Prisma.Decimal | null) {
  const paidAmount = new Decimal(paid?.toString() ?? "0");
  const outstanding = new Decimal(total?.toString() ?? "0").minus(paidAmount);
  return { paidAmount: paidAmount.toFixed(2), outstanding: outstanding.toFixed(2) };
}

export function createCustomerPaymentsRouter() {
  const router = Router();
  const path = "/:businessId/sales/:recordId/payments";

  router.get(path, ...read, async (req, res) => {
    const data = await prisma.$transaction(async tx => {
      const entry = await invoice(tx, req);
      const payments = await tx.customerPayment.findMany({
        where: { businessId: entry.businessId, invoiceId: entry.id }, select: paymentSelect,
        orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      });
      const paid = payments.reduce((sum, payment) =>
        payment.cancelledAt ? sum : sum.plus(payment.amount), new Decimal(0));
      const balance = totals(entry.status === "POSTED" ? entry.total : null, paid);
      const paymentStatus = entry.status !== "POSTED" ? "UNPAID"
        : paid.eq(entry.total) ? "PAID" : paid.isZero() ? "UNPAID" : "PARTIALLY_PAID";
      return { ...balance, paymentStatus, payments: payments.map(dateOnly) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    res.json({ success: true, data });
  });

  router.post(path, ...writeAccess("recordCustomerPayments"), async (req, res) => {
    const data = paymentInput.parse(req.body);
    const { payment, replay } = await prisma.$transaction(async tx => {
      const entry = await lockInvoice(tx, req);
      const scope = { businessId: entry.businessId, invoiceId: entry.id };
      const existing = await tx.customerPayment.findUnique({
        where: { businessId_invoiceId_requestId: { ...scope, requestId: data.requestId } }, select: paymentSelect,
      });
      if (existing) {
        if (!existing.amount.eq(data.amount) || existing.date.getTime() !== data.date.getTime()
          || existing.paymentMethod !== data.paymentMethod || existing.reference !== (data.reference ?? null)
          || existing.notes !== (data.notes ?? null)) throw new AppError("Payment request was already used with different details", 409);
        return { payment: existing, replay: true };
      }
      if (entry.status !== "POSTED") throw new AppError("Only posted invoices accept payments", 409);
      const previous = await tx.customerPayment.aggregate({ where: { ...scope, cancelledAt: null }, _sum: { amount: true } });
      if (data.amount.plus(previous._sum.amount ?? 0).gt(entry.total))
        throw new AppError("Payment exceeds the outstanding balance", 409);
      const payment = await tx.customerPayment.create({
        data: { ...data, ...scope, createdById: req.businessAccess!.userId }, select: paymentSelect,
      });
      return { payment, replay: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.status(replay ? 200 : 201).json({ success: true, data: dateOnly(payment) });
  });

  router.post(path + "/:paymentId/cancel", ...writeAccess("cancelCustomerPayments"), async (req, res) => {
    documentAction.parse(req.body);
    const id = recordId.parse(req.params.paymentId);
    const data = await prisma.$transaction(async tx => {
      const entry = await lockInvoice(tx, req);
      const where = { id, businessId: entry.businessId, invoiceId: entry.id };
      const [updated] = await tx.customerPayment.updateManyAndReturn({
        where: { ...where, cancelledAt: null }, data: { cancelledAt: new Date() }, select: paymentSelect,
      });
      const payment = updated ?? await tx.customerPayment.findFirst({ where, select: paymentSelect });
      if (!payment) throw new AppError("Payment not found", 404);
      return dateOnly(payment);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.json({ success: true, data });
  });

  async function customerBalance(req: Request, customerId?: string) {
    return prisma.$transaction(async tx => {
      const target = scope(req);
      if (customerId && !await tx.customer.findFirst({ where: { ...target, id: customerId }, select: { id: true } }))
        throw new AppError("Customer not found", 404);
      const where = { ...target, status: "POSTED" as const, customerId: customerId ?? { not: null } };
      const invoices = await tx.salesInvoice.aggregate({ where, _sum: { total: true } });
      const payments = await tx.customerPayment.aggregate({
        where: { businessId: target.businessId, cancelledAt: null, invoice: where }, _sum: { amount: true },
      });
      return totals(invoices._sum.total, payments._sum.amount);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  router.get("/:businessId/customers/:recordId/balance", ...read, async (req, res) => {
    res.json({ success: true, data: await customerBalance(req, recordId.parse(req.params.recordId)) });
  });
  router.get("/:businessId/customer-balances/summary", ...read, async (req, res) => {
    res.json({ success: true, data: await customerBalance(req) });
  });
  return router;
}
