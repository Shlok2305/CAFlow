import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readAccess, scope } from "./commerce.http.js";
import { PaymentDecimal as Decimal, paymentAmounts } from "./paymentAmounts.js";
import { csvHeaders, csvRow } from "./csv.js";

const date = z.iso.date().refine(value => !value.startsWith("0000-"), "Enter a valid date");
const range = z.strictObject({
  from: date.optional(), to: date.optional(), detail: z.literal("summary").optional(),
}).refine(
  ({ from, to }) => !from || !to || from <= to,
  { path: ["to"], message: "End date must be on or after start date" },
).refine(({ from, to }) => !from || !to || (Date.parse(to) - Date.parse(from)) / 86400000 <= 366,
  { path: ["to"], message: "Select a report period of at most 367 calendar days" });
const exportRange = z.strictObject({ from: date.optional(), to: date.optional() }).refine(
  ({ from, to }) => !from || !to || from <= to,
  { path: ["to"], message: "End date must be on or after start date" });
const asDate = (value?: string) => value ? new Date(value + "T00:00:00.000Z") : undefined;
const money = (amount: Prisma.Decimal | null) => amount?.toFixed(2) ?? "0.00";
const decimal = (amount: Prisma.Decimal | null) => new Decimal(amount?.toString() ?? "0");
const dateFilter = (from?: string, to?: string) => Prisma.sql`
  ${from ? Prisma.sql`AND d.date >= ${from}::date` : Prisma.empty}
  ${to ? Prisma.sql`AND d.date <= ${to}::date` : Prisma.empty}
`;

type TrendRow = { day: string; month: string; sales: Prisma.Decimal; purchases: Prisma.Decimal };
type ProductRow = { name: string; quantity: Prisma.Decimal; revenue: Prisma.Decimal };

function groupTrends(rows: TrendRow[], period: "day" | "month") {
  const totals = new Map<string, { sales: Prisma.Decimal; purchases: Prisma.Decimal }>();
  for (const row of rows) {
    const key = row[period];
    const previous = totals.get(key);
    totals.set(key, {
      sales: decimal(previous?.sales ?? null).plus(row.sales),
      purchases: decimal(previous?.purchases ?? null).plus(row.purchases),
    });
  }
  return [...totals].map(([period, value]) => ({
    period, sales: money(value.sales), purchases: money(value.purchases),
  }));
}

export function createReportsRouter() {
  const router = Router();
  router.get("/:businessId/reports/trends.csv", ...readAccess("viewFinancialOverview"), async (req, res) => {
    const { from, to } = exportRange.parse(req.query);
    const target = scope(req);
    const business = await prisma.business.findFirst({ where: { id: target.businessId, ...target.business }, select: { id: true } });
    if (!business) throw new AppError("Business not found", 404);
    csvHeaders(res, "caflow-financial-trends.csv");
    await csvRow(res, ["Date", "Net posted sales excluding tax", "Posted purchases"], 1);
    await prisma.$transaction(async tx => {
      let cursor: string | null = null;
      for (;;) {
        const after: Prisma.Sql = cursor ? Prisma.sql`AND d.date > ${cursor}::date` : Prisma.empty;
        const rows: TrendRow[] = await tx.$queryRaw<TrendRow[]>`
          SELECT to_char(date, 'YYYY-MM-DD') AS day, to_char(date, 'YYYY-MM') AS month,
            sum(sales) AS sales, sum(purchases) AS purchases
          FROM (
            SELECT d.date, d.total - d.tax AS sales, 0::numeric AS purchases
              FROM "SalesInvoice" d WHERE d."businessId" = ${business.id} AND d.status = 'POSTED' ${dateFilter(from, to)} ${after}
            UNION ALL
            SELECT d.date, 0::numeric AS sales, d.total AS purchases
              FROM "Purchase" d WHERE d."businessId" = ${business.id} AND d.status = 'POSTED' ${dateFilter(from, to)} ${after}
          ) activity GROUP BY date ORDER BY date LIMIT 250
        `;
        for (const row of rows) if (!await csvRow(res, [row.day, money(row.sales), money(row.purchases)], 1)) return;
        if (rows.length < 250 || res.destroyed) return;
        cursor = rows.at(-1)!.day;
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120000 });
    res.end();
  });
  router.get("/:businessId/reports/dashboard", ...readAccess("viewFinancialOverview"), async (req, res) => {
    const { from, to } = range.parse(req.query);
    const posted = { ...scope(req), status: "POSTED" as const };
    const stock = { businessId: posted.businessId, currentStock: { gt: 0 }, product: { business: posted.business } };
    const [sales, valuation] = await prisma.$transaction(async tx => Promise.all([
      tx.salesInvoice.aggregate({ where: { ...posted, date: { gte: asDate(from), lte: asDate(to) } },
        _sum: { total: true, tax: true, costOfGoodsSold: true }, _count: { _all: true, costOfGoodsSold: true } }),
      tx.productVariant.aggregate({ where: stock, _sum: { inventoryValue: true },
        _count: { _all: true, inventoryValue: true } }),
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const netRevenue = decimal(sales._sum.total).minus(sales._sum.tax ?? 0);
    const incompleteSaleCount = sales._count._all - sales._count.costOfGoodsSold;
    const uncostedVariantCount = valuation._count._all - valuation._count.inventoryValue;
    res.json({ success: true, data: {
      netRevenue: money(netRevenue),
      grossProfit: incompleteSaleCount ? null : netRevenue.minus(sales._sum.costOfGoodsSold ?? 0).toFixed(2),
      inventoryValue: uncostedVariantCount ? null : money(valuation._sum.inventoryValue),
      incompleteSaleCount, uncostedVariantCount,
    } });
  });
  router.get("/:businessId/reports/summary", ...readAccess("viewFinancialOverview"), async (req, res) => {
    const { from, to, detail } = range.parse(req.query);
    const date = { gte: asDate(from), lte: asDate(to) };
    const posted = { ...scope(req), status: "POSTED" as const };
    const active = { ...scope(req), cancelledAt: null };
    const throughEnd = { ...posted, date: { lte: date.lte } };
    const paymentsThroughEnd = { businessId: posted.businessId, cancelledAt: null, date: { lte: date.lte } };
    const data = await prisma.$transaction(async tx => {
      const sales = await tx.salesInvoice.aggregate({
        where: { ...posted, date },
        _sum: { total: true, tax: true, costOfGoodsSold: true },
        _count: { _all: true, costOfGoodsSold: true },
      });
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
      const stock = { businessId: posted.businessId, currentStock: { gt: 0 }, product: { business: posted.business } };
      const valuation = await tx.productVariant.aggregate({
        where: stock, _sum: { inventoryValue: true }, _count: { _all: true, inventoryValue: true },
      });
      const lowStock = detail ? [] : await tx.productVariant.findMany({
        where: {
          businessId: posted.businessId, product: { active: true, business: posted.business },
          currentStock: { lte: tx.productVariant.fields.lowStockThreshold },
        },
        orderBy: [{ currentStock: "asc" }, { id: "asc" }], take: 10,
        select: { sku: true, currentStock: true, lowStockThreshold: true, product: { select: { name: true } } },
      });
      // Anchor the raw aggregations to a membership in the same read snapshot.
      const business = detail ? null : await tx.business.findFirst({
        where: { id: posted.businessId, ...posted.business }, select: { id: true },
      });
      const [trends, topProducts] = business ? await Promise.all([
        tx.$queryRaw<TrendRow[]>`
          SELECT to_char(date, 'YYYY-MM-DD') AS day, to_char(date, 'YYYY-MM') AS month,
            sum(sales) AS sales, sum(purchases) AS purchases
          FROM (
            SELECT d.date, d.total - d.tax AS sales, 0::numeric AS purchases
              FROM "SalesInvoice" d WHERE d."businessId" = ${business.id} AND d.status = 'POSTED' ${dateFilter(from, to)}
            UNION ALL
            SELECT d.date, 0::numeric AS sales, d.total AS purchases
              FROM "Purchase" d WHERE d."businessId" = ${business.id} AND d.status = 'POSTED' ${dateFilter(from, to)}
          ) activity GROUP BY date ORDER BY date LIMIT 368
        `,
        tx.$queryRaw<ProductRow[]>`
          SELECT i."productName" AS name, sum(i.quantity) AS quantity, sum(i.subtotal - i.discount) AS revenue
          FROM "SalesInvoice" d
          JOIN "SalesInvoiceItem" i ON i."invoiceId" = d.id AND i."businessId" = d."businessId"
          WHERE d."businessId" = ${business.id} AND d.status = 'POSTED' ${dateFilter(from, to)}
          GROUP BY i."productName" ORDER BY revenue DESC, i."productName" LIMIT 10
        `,
      ]) : [[], []] as const;
      if (trends.length > 367) throw new AppError("Report has more than 367 daily periods. Select a shorter date range.", 400);
      const netRevenue = decimal(sales._sum.total).minus(sales._sum.tax ?? 0);
      const incompleteSaleCount = sales._count._all - sales._count.costOfGoodsSold;
      const uncostedVariantCount = valuation._count._all - valuation._count.inventoryValue;
      const cogs = incompleteSaleCount ? null : decimal(sales._sum.costOfGoodsSold);
      const grossProfit = cogs === null ? null : netRevenue.minus(cogs);
      const operatingProfit = grossProfit?.minus(expenses._sum.amount ?? 0);
      return {
        sales: money(sales._sum.total), purchases: money(purchases._sum.total), expenses: money(expenses._sum.amount),
        customerPayments: money(received._sum.amount), supplierPayments: money(paid._sum.amount),
        receivables: paymentAmounts(invoiced._sum.total, invoicePayments._sum.amount).outstanding,
        payables: paymentAmounts(ordered._sum.total, orderPayments._sum.amount).outstanding,
        netRevenue: money(netRevenue), cogs: cogs?.toFixed(2) ?? null,
        grossProfit: grossProfit?.toFixed(2) ?? null,
        grossMargin: netRevenue.isZero() ? null : grossProfit?.div(netRevenue).times(100).toFixed(2) ?? null,
        operatingProfit: operatingProfit?.toFixed(2) ?? null,
        netCashMovement: decimal(received._sum.amount).minus(paid._sum.amount ?? 0).minus(expenses._sum.amount ?? 0).toFixed(2),
        inventoryValue: uncostedVariantCount ? null : money(valuation._sum.inventoryValue),
        incompleteSaleCount, uncostedVariantCount,
        topProducts: topProducts.map(row => ({ name: row.name, quantity: row.quantity.toString(), revenue: money(row.revenue) })),
        lowStock: lowStock.map(row => ({ name: row.product.name, sku: row.sku,
          quantity: row.currentStock.toString(), threshold: row.lowStockThreshold.toString() })),
        trends: { daily: groupTrends([...trends], "day"), monthly: groupTrends([...trends], "month") },
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    res.json({ success: true, data });
  });
  return router;
}
