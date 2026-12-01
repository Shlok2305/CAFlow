import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { Type } from "@google/genai";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";

export const toolNames = ["financial_summary", "sales_purchases", "profit_expenses", "inventory_low_stock",
  "top_products", "customer_balances", "supplier_balances", "gst_summary", "pending_compliance"] as const;
export type ToolName = typeof toolNames[number];
const date = z.iso.date();
const argsSchema = z.strictObject({ from: date, to: date }).refine(value => value.from <= value.to);
export const declarations = toolNames.map(name => ({
  name, description: `Read ${name.replaceAll("_", " ")} for the selected business and inclusive date range.`,
  parameters: { type: Type.OBJECT, properties: { from: { type: Type.STRING, description: "YYYY-MM-DD" },
    to: { type: Type.STRING, description: "YYYY-MM-DD" } }, required: ["from", "to"] },
}));
const money = (value: Prisma.Decimal | null | undefined) => value?.toFixed(2) ?? "0.00";
const sum = (items: { amount: Prisma.Decimal }[]) => items.reduce((total, item) => total.plus(item.amount), new Prisma.Decimal(0));

export async function executeTool(name: string, argumentsValue: unknown, businessId: string, userId: string) {
  if (!toolNames.includes(name as ToolName)) throw new AppError("Unknown assistant tool", 400);
  const { from, to } = argsSchema.parse(argumentsValue);
  const membership = await prisma.businessMember.findUnique({ where: { userId_businessId: { userId, businessId } } });
  if (!membership || !["OWNER", "ADMIN", "ACCOUNTANT"].includes(membership.role)) throw new AppError("Permission denied", 403);
  const period = { from, to };
  const range = { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) };
  const scope = { businessId };
  const posted = { ...scope, status: "POSTED" as const, date: range };
  const source = { source: "CAFlow recorded transactions", period, limitations: "Historical cost and GST snapshots may be incomplete. Review source records." };
  if (name === "financial_summary" || name === "sales_purchases" || name === "profit_expenses") {
    const [sales, purchases, expenses] = await Promise.all([
      prisma.salesInvoice.aggregate({ where: posted, _sum: { total: true, tax: true, costOfGoodsSold: true }, _count: { _all: true, costOfGoodsSold: true } }),
      prisma.purchase.aggregate({ where: posted, _sum: { total: true } }),
      prisma.expense.aggregate({ where: { ...scope, cancelledAt: null, date: range }, _sum: { amount: true } }),
    ]);
    const netSales = new Prisma.Decimal(sales._sum.total ?? 0).minus(sales._sum.tax ?? 0);
    const costingComplete = sales._count._all === sales._count.costOfGoodsSold;
    const daily = name === "sales_purchases" ? await Promise.all([
      prisma.salesInvoice.groupBy({ by: ["date"], where: posted, _sum: { total: true }, orderBy: { date: "asc" }, take: 365 }),
      prisma.purchase.groupBy({ by: ["date"], where: posted, _sum: { total: true }, orderBy: { date: "asc" }, take: 365 }),
    ]) : null;
    return { ...source, postedSales: money(sales._sum.total), postedPurchases: money(purchases._sum.total),
      salesExcludingRecordedTax: money(netSales), expenses: money(expenses._sum.amount),
      cogs: costingComplete ? money(sales._sum.costOfGoodsSold) : null,
      grossProfit: costingComplete ? money(netSales.minus(sales._sum.costOfGoodsSold ?? 0)) : null,
      estimatedOperatingProfit: costingComplete ? money(netSales.minus(sales._sum.costOfGoodsSold ?? 0).minus(expenses._sum.amount ?? 0)) : null,
      dailySales: daily?.[0].map(row => ({ date: row.date.toISOString().slice(0, 10), amount: money(row._sum.total) })),
      dailyPurchases: daily?.[1].map(row => ({ date: row.date.toISOString().slice(0, 10), amount: money(row._sum.total) })),
      limitations: daily && (daily[0].length === 365 || daily[1].length === 365)
        ? "Daily trend is limited to 365 dates. Narrow the period for complete trends." : source.limitations };
  }
  if (name === "inventory_low_stock") {
    const count = await prisma.productVariant.count({ where: { businessId, product: { businessId, active: true } } });
    const rows = await prisma.productVariant.findMany({ where: { businessId, product: { businessId, active: true } },
      select: { sku: true, currentStock: true, lowStockThreshold: true, inventoryValue: true, product: { select: { name: true } } }, take: 500 });
    const valuationComplete = count === rows.length && rows.every(row => row.currentStock.lte(0) || row.inventoryValue !== null);
    return { ...source, asOf: new Date().toISOString(), totalVariants: count,
      lowStock: rows.filter(row => row.currentStock.lte(row.lowStockThreshold)).slice(0, 25).map(row => ({
        product: row.product.name, sku: row.sku, stock: row.currentStock.toString(), threshold: row.lowStockThreshold.toString() })),
      inventoryValuation: valuationComplete ? money(sum(rows.filter(row => row.inventoryValue !== null).map(row => ({ amount: row.inventoryValue! })))) : null,
      limitations: "Current inventory snapshot. Valuation is unavailable when on-hand cost is incomplete or the catalogue exceeds 500 variants. Low-stock list shows at most 25 variants." };
  }
  if (name === "top_products") {
    const count = await prisma.salesInvoiceItem.count({ where: { document: posted } });
    if (count > 10000) return { ...source, products: null, limitations: "More than 10,000 sales lines. Top products are unavailable in this assistant." };
    const rows = await prisma.salesInvoiceItem.findMany({ where: { document: posted }, select: { productName: true, quantity: true, subtotal: true, discount: true }, take: 10000 });
    const grouped = new Map<string, { quantity: Prisma.Decimal; revenue: Prisma.Decimal }>();
    for (const row of rows) { const prior = grouped.get(row.productName) ?? { quantity: new Prisma.Decimal(0), revenue: new Prisma.Decimal(0) };
      grouped.set(row.productName, { quantity: prior.quantity.plus(row.quantity), revenue: prior.revenue.plus(row.subtotal).minus(row.discount) }); }
    return { ...source, products: [...grouped].sort((a, b) => b[1].quantity.cmp(a[1].quantity)).slice(0, 10)
      .map(([product, value]) => ({ product, quantity: value.quantity.toString(), revenueExcludingTax: money(value.revenue) })),
      limitations: "Posted sales only. At most 10,000 line items are scanned." };
  }
  if (name === "customer_balances" || name === "supplier_balances") {
    const customers = name === "customer_balances";
    const receivable = customers ? await prisma.salesInvoice.aggregate({ where: { ...scope, status: "POSTED", date: { lte: range.lte } }, _sum: { total: true } }) : null;
    const payable = customers ? null : await prisma.purchase.aggregate({ where: { ...scope, status: "POSTED", date: { lte: range.lte } }, _sum: { total: true } });
    const received = customers ? await prisma.customerPayment.aggregate({ where: { businessId, cancelledAt: null, date: { lte: range.lte }, invoice: { status: "POSTED", date: { lte: range.lte } } }, _sum: { amount: true } }) : null;
    const paid = customers ? null : await prisma.supplierPayment.aggregate({ where: { businessId, cancelledAt: null, date: { lte: range.lte }, purchase: { status: "POSTED", date: { lte: range.lte } } }, _sum: { amount: true } });
    const total = new Prisma.Decimal(receivable?._sum.total ?? payable?._sum.total ?? 0);
    return { ...source, asOf: to, outstanding: money(total.minus(received?._sum.amount ?? paid?._sum.amount ?? 0)),
      limitations: "Open balance through period end. Includes prior periods and at most 10,000 documents." };
  }
  if (name === "gst_summary") {
    const [sales, purchases, outward, inward] = await Promise.all([prisma.salesInvoice.aggregate({ where: posted, _sum: { tax: true } }),
      prisma.purchase.aggregate({ where: posted, _sum: { tax: true } }),
      prisma.salesInvoiceItem.aggregate({ where: { document: posted }, _sum: { cgstAmount: true, sgstAmount: true, utgstAmount: true, igstAmount: true } }),
      prisma.purchaseItem.aggregate({ where: { document: posted }, _sum: { cgstAmount: true, sgstAmount: true, utgstAmount: true, igstAmount: true } })]);
    return { ...source, recordedSalesTax: money(sales._sum.tax), recordedPurchaseTax: money(purchases._sum.tax),
      outwardComponents: { cgst: money(outward._sum.cgstAmount), sgst: money(outward._sum.sgstAmount),
        utgst: money(outward._sum.utgstAmount), igst: money(outward._sum.igstAmount) },
      inwardComponents: { cgst: money(inward._sum.cgstAmount), sgst: money(inward._sum.sgstAmount),
        utgst: money(inward._sum.utgstAmount), igst: money(inward._sum.igstAmount) },
      verifiedInputTaxCredit: null, indicativeNetLiability: null,
      limitations: "Recorded tax includes historical manual entries. Use the GST report for component and completeness review. Purchase tax is not verified ITC." };
  }
  const tasks = await prisma.complianceTask.findMany({ where: { businessId, completedAt: null, dueDate: { lte: range.lte } },
    select: { title: true, dueDate: true, taxPeriod: true, kind: true }, take: 50, orderBy: { dueDate: "asc" } });
  return { ...source, tasks: tasks.map(task => ({ ...task, dueDate: task.dueDate.toISOString().slice(0, 10) })),
    limitations: "Manually configured tasks through the period end. Deadlines require source verification." };
}
