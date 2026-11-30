import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { readAccess, scope } from "./commerce.http.js";
import { paymentAmounts } from "./paymentAmounts.js";

const date = z.iso.date().refine(value => !value.startsWith("0000-"), "Enter a valid date");
const range = z.strictObject({ from: date.optional(), to: date.optional() }).refine(
  ({ from, to }) => !from || !to || from <= to,
  { path: ["to"], message: "End date must be on or after start date" },
);
const asDate = (value?: string) => value ? new Date(value + "T00:00:00.000Z") : undefined;
const money = (amount: Prisma.Decimal | null) => amount?.toFixed(2) ?? "0.00";

export function createReportsRouter() {
  const router = Router();
  router.get("/:businessId/reports/summary", ...readAccess("viewFinancialOverview"), async (req, res) => {
    const { from, to } = range.parse(req.query);
    const date = { gte: asDate(from), lte: asDate(to) };
    const posted = { ...scope(req), status: "POSTED" as const };
    const active = { ...scope(req), cancelledAt: null };
    const throughEnd = { ...posted, date: { lte: date.lte } };
    const paymentsThroughEnd = { businessId: posted.businessId, cancelledAt: null, date: { lte: date.lte } };
    const data = await prisma.$transaction(async tx => {
      const sales = await tx.salesInvoice.aggregate({ where: { ...posted, date }, _sum: { total: true } });
      const purchases = await tx.purchase.aggregate({ where: { ...posted, date }, _sum: { total: true } });
      const expenses = await tx.expense.aggregate({ where: { ...active, date }, _sum: { amount: true } });
      const received = await tx.customerPayment.aggregate({
        where: { businessId: posted.businessId, cancelledAt: null, date, invoice: posted }, _sum: { amount: true },
      });
      const paid = await tx.supplierPayment.aggregate({
        where: { businessId: posted.businessId, cancelledAt: null, date, purchase: posted }, _sum: { amount: true },
      });
      const invoiced = await tx.salesInvoice.aggregate({ where: throughEnd, _sum: { total: true } });
      const ordered = await tx.purchase.aggregate({ where: throughEnd, _sum: { total: true } });
      const invoicePayments = await tx.customerPayment.aggregate({
        where: { ...paymentsThroughEnd, invoice: throughEnd }, _sum: { amount: true },
      });
      const orderPayments = await tx.supplierPayment.aggregate({
        where: { ...paymentsThroughEnd, purchase: throughEnd }, _sum: { amount: true },
      });
      return {
        sales: money(sales._sum.total), purchases: money(purchases._sum.total), expenses: money(expenses._sum.amount),
        customerPayments: money(received._sum.amount), supplierPayments: money(paid._sum.amount),
        receivables: paymentAmounts(invoiced._sum.total, invoicePayments._sum.amount).outstanding,
        payables: paymentAmounts(ordered._sum.total, orderPayments._sum.amount).outstanding,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    res.json({ success: true, data });
  });
  return router;
}
