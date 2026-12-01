import { Router } from "express";
import { z } from "zod";
import { ExpenseCategory, ExpensePaymentMethod, Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import { AppError } from "../../middleware/errorHandler.js";
import { includes, pageArgs, readAccess, scope, writeAccess } from "../commerce/commerce.http.js";

const date = z.iso.date().refine(value => !value.startsWith("0000-"), "Enter a valid expense date");
const asDate = (value: string) => new Date(value + "T00:00:00.000Z");
const amount = z.string().trim()
  .regex(/^\d{1,16}(?:\.\d{1,2})?$/, "Use a decimal string with up to two decimal places")
  .transform(value => new Prisma.Decimal(value)).refine(value => value.gt(0), "Amount must be positive");
const expense = z.strictObject({
  title: z.string().trim().min(1).max(150),
  category: z.enum(ExpenseCategory),
  amount,
  date: date.transform(asDate),
  paymentMethod: z.enum(ExpensePaymentMethod),
  notes: z.string().trim().min(1).max(2000).nullable().optional(),
});
const patch = expense.partial().refine(value => Object.keys(value).length > 0, "Provide at least one field");
const filters = z.strictObject({
  q: z.string().trim().max(100).optional(),
  from: date.optional(),
  to: date.optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
}).refine(({ from, to }) => !from || !to || from <= to, {
  path: ["to"], message: "End date must be on or after start date",
});
const read = readAccess("readExpenses");
const write = writeAccess("manageExpenses");
const path = "/:businessId/expenses";
const select = {
  id: true, title: true, category: true, amount: true, date: true, paymentMethod: true,
  notes: true, createdAt: true, updatedAt: true, cancelledAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.ExpenseSelect;

function toResponse<T extends { date: Date; amount: Prisma.Decimal }>(entry: T) {
  return { ...entry, date: entry.date.toISOString().slice(0, 10), amount: entry.amount.toFixed(2) };
}

export function createExpensesRouter() {
  const router = Router();

  router.get(path, ...read, async (req, res) => {
    const query = filters.parse(req.query);
    const term = query.q ? includes(query.q) : undefined;
    const where = {
      ...scope(req),
      date: query.from || query.to ? {
        gte: query.from ? asDate(query.from) : undefined,
        lte: query.to ? asDate(query.to) : undefined,
      } : undefined,
      OR: term ? [{ title: term }, { notes: term }] : undefined,
    };
    const [rows, total, totals] = await prisma.$transaction([
      prisma.expense.findMany({ where, select, orderBy: [{ date: "desc" }, { id: "desc" }], ...pageArgs(query) }),
      prisma.expense.count({ where }),
      prisma.expense.aggregate({ where: { ...where, cancelledAt: null }, _sum: { amount: true } }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    res.json({
      success: true, data: rows.map(toResponse), expenseTotal: totals._sum.amount?.toFixed(2) ?? "0.00",
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    });
  });

  router.get(path + "/summary", ...read, async (req, res) => {
    const result = await prisma.expense.aggregate({
      where: { ...scope(req), cancelledAt: null }, _sum: { amount: true },
    });
    res.json({ success: true, data: { expenseTotal: result._sum.amount?.toFixed(2) ?? "0.00" } });
  });

  router.post(path, ...write, async (req, res) => {
    const input = expense.parse(req.body);
    const target = scope(req);
    const createdById = req.businessAccess!.userId;
    const entry = await prisma.$transaction(async tx => {
      const business = await tx.business.findFirst({ where: { id: target.businessId, ...target.business }, select: { id: true } });
      if (!business) throw new AppError("Business not found", 404);
      const created = await tx.expense.create({ data: { ...input, businessId: business.id, createdById }, select });
      await recordAudit(tx, req, { businessId: business.id, action: "expense.create", entityType: "Expense", entityId: created.id });
      return created;
    });
    res.status(201).json({ success: true, data: toResponse(entry) });
  });

  router.patch(path + "/:expenseId", ...write, async (req, res) => {
    const id = z.uuid().parse(req.params.expenseId);
    const data = patch.parse(req.body);
    const where = { ...scope(req), id };
    const [entry] = await prisma.$transaction(async tx => {
      const rows = await tx.expense.updateManyAndReturn({ where: { ...where, cancelledAt: null }, data, select });
      if (rows[0]) await recordAudit(tx, req, { businessId: req.businessAccess!.id, action: "expense.update", entityType: "Expense", entityId: rows[0].id });
      return rows;
    });
    if (!entry) {
      const current = await prisma.expense.findFirst({ where, select: { id: true } });
      if (!current) throw new AppError("Expense not found", 404);
      throw new AppError("Cancelled expenses cannot be edited", 409);
    }
    res.json({ success: true, data: toResponse(entry) });
  });

  router.post(path + "/:expenseId/cancel", ...write, async (req, res) => {
    const id = z.uuid().parse(req.params.expenseId);
    z.strictObject({}).parse(req.body ?? {});
    const where = { ...scope(req), id };
    const [updated] = await prisma.$transaction(async tx => {
      const rows = await tx.expense.updateManyAndReturn({ where: { ...where, cancelledAt: null }, data: { cancelledAt: new Date() }, select });
      if (rows[0]) await recordAudit(tx, req, { businessId: req.businessAccess!.id, action: "expense.cancel", entityType: "Expense", entityId: rows[0].id });
      return rows;
    });
    const entry = updated ?? await prisma.expense.findFirst({ where, select });
    if (!entry) throw new AppError("Expense not found", 404);
    res.json({ success: true, data: toResponse(entry) });
  });

  return router;
}
