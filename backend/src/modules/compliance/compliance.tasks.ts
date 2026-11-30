import type { Request, Router } from "express";
import { z } from "zod";
import prisma from "../../lib/prisma.js";
import { businessPermissions } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readAccess, scope, writeAccess } from "../commerce/commerce.http.js";
import { calendarDate, indiaToday, isoDate, taxPeriod, toDate } from "./compliance.dates.js";

const read = readAccess("manageCompliance");
const write = writeAccess("manageCompliance");
const optionalDate = calendarDate.nullable().optional();
const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
const sourceUrl = z.url().max(2000).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      && ["gst.gov.in", "cbic-gst.gov.in"].some(host => url.hostname === host || url.hostname.endsWith("." + host));
  } catch {
    return false;
  }
}, "Use an HTTPS link on the official GST Portal, GST tutorial or CBIC website");
const input = z.strictObject({
  kind: z.enum(["REVIEW", "REMINDER"]).optional(),
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().min(1).max(2000),
  taxPeriod,
  dueDate: calendarDate,
  sourceUrl: sourceUrl.nullable().optional(),
  ruleEffectiveDate: optionalDate,
  verifiedOn: optionalDate,
  notes: optionalText(2000),
  completed: z.boolean().optional(),
});
const patch = input.partial().refine(value => Object.keys(value).length > 0, "Provide at least one field");

const select = {
  id: true, kind: true, title: true, description: true, taxPeriod: true, dueDate: true,
  sourceUrl: true, ruleEffectiveDate: true, verifiedOn: true, notes: true, completedAt: true,
  createdAt: true, updatedAt: true,
} as const;

function payload(value: z.infer<typeof patch>, today: string) {
  const { dueDate, ruleEffectiveDate, verifiedOn, completed, ...values } = value;
  if (verifiedOn && verifiedOn > today) throw new AppError("Verification date cannot be in the future", 400);
  return {
    ...values,
    dueDate: dueDate === undefined ? undefined : toDate(dueDate),
    ruleEffectiveDate: ruleEffectiveDate ? toDate(ruleEffectiveDate) : ruleEffectiveDate,
    verifiedOn: verifiedOn ? toDate(verifiedOn) : verifiedOn,
    completedAt: completed === undefined ? undefined : completed ? new Date() : null,
  };
}

function taskView<T extends { dueDate: Date; ruleEffectiveDate: Date | null; verifiedOn: Date | null; completedAt: Date | null }>(
  task: T, today: string,
) {
  const dueDate = isoDate(task.dueDate);
  return {
    ...task, dueDate,
    ruleEffectiveDate: task.ruleEffectiveDate ? isoDate(task.ruleEffectiveDate) : null,
    verifiedOn: task.verifiedOn ? isoDate(task.verifiedOn) : null,
    status: task.completedAt ? "COMPLETED" : dueDate < today ? "OVERDUE" : "PENDING",
  };
}

function taskWhere(req: Request) {
  return {
    ...scope(req),
    OR: [
      { kind: "REVIEW" },
      { business: { members: { some: manager(req) } } },
    ],
  };
}

function manager(req: Request) {
  return { userId: req.businessAccess!.userId, role: { in: businessPermissions.edit } };
}

const assertEvidence = (data: { sourceUrl?: unknown; ruleEffectiveDate?: unknown; verifiedOn?: unknown }) => {
  if (!data.sourceUrl && (data.ruleEffectiveDate || data.verifiedOn))
    throw new AppError("Add an official source before entering rule evidence dates", 400);
};

function requireReminderPermission(req: Request, kind?: string) {
  if (kind === "REMINDER" && req.businessAccess!.role === "ACCOUNTANT") {
    throw new AppError("Only owners and admins can manage reminders", 403);
  }
}

export function registerTasks(router: Router, path: string) {
  router.get(path, ...read, async (req, res) => {
    const filters = z.strictObject({ taxPeriod: taxPeriod.optional() }).parse(req.query);
    const rows = await prisma.complianceTask.findMany({
      where: { ...taskWhere(req), ...filters }, select,
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    });
    const today = indiaToday();
    res.json({ success: true, data: rows.map(task => taskView(task, today)) });
  });

  router.post(path, ...write, async (req, res) => {
    const values = input.parse(req.body);
    requireReminderPermission(req, values.kind);
    assertEvidence(values);
    const today = indiaToday();
    const changes = payload(values, today);
    const task = await prisma.$transaction(async tx => {
      const target = scope(req);
      const business = await tx.business.findFirst({
        where: {
          id: target.businessId, ...target.business,
          ...(values.kind === "REMINDER" ? {
            members: { some: manager(req) },
          } : {}),
        }, select: { id: true },
      });
      if (!business) throw new AppError("Business not found", 404);
      return tx.complianceTask.create({ data: {
        ...changes, businessId: business.id, title: values.title, description: values.description,
        taxPeriod: values.taxPeriod, dueDate: toDate(values.dueDate),
      }, select });
    });
    res.status(201).json({ success: true, data: taskView(task, today) });
  });

  router.patch(path + "/:taskId", ...write, async (req, res) => {
    const id = z.uuid().parse(req.params.taskId);
    const values = patch.parse(req.body);
    requireReminderPermission(req, values.kind);
    const today = indiaToday();
    const changes = payload(values, today);
    const target = taskWhere(req);
    const where = values.kind === "REMINDER" ? {
      ...target, id, business: { members: { some: manager(req) } },
    } : { ...target, id };
    const updated = await prisma.$transaction(async tx => {
      const task = await tx.complianceTask.findFirst({ where, select });
      if (!task) throw new AppError("Compliance task not found", 404);
      assertEvidence({
        sourceUrl: changes.sourceUrl === undefined ? task.sourceUrl : changes.sourceUrl,
        ruleEffectiveDate: changes.ruleEffectiveDate === undefined ? task.ruleEffectiveDate : changes.ruleEffectiveDate,
        verifiedOn: changes.verifiedOn === undefined ? task.verifiedOn : changes.verifiedOn,
      });
      const [record] = await tx.complianceTask.updateManyAndReturn({
        where: { ...where, updatedAt: task.updatedAt }, data: changes, select,
      });
      if (!record) throw new AppError("This compliance task changed. Refresh and retry.", 409);
      return record;
    });
    res.json({ success: true, data: taskView(updated, today) });
  });

  router.delete(path + "/:taskId", ...write, async (req, res) => {
    const id = z.uuid().parse(req.params.taskId);
    const result = await prisma.complianceTask.deleteMany({ where: { ...taskWhere(req), id } });
    if (!result.count) throw new AppError("Compliance task not found", 404);
    res.status(204).end();
  });
}
