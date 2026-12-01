import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readAccess, scope } from "../commerce/commerce.http.js";
import { gstin, stateCode } from "../commerce/gst.validation.js";
import { calendarDate as isoDateSchema, isoDate, reportPeriod, reportQuery, taxPeriod as taxPeriodSchema, toDate } from "./compliance.dates.js";
import { registerTasks } from "./compliance.tasks.js";
import { csvHeaders, csvRow } from "../commerce/csv.js";

const read = readAccess("viewFinancialOverview");
const Decimal = Prisma.Decimal.clone({ precision: 48 });
const taxKeys = ["taxableValue", "cgst", "sgst", "utgst", "igst"] as const;
type TaxParts = Record<(typeof taxKeys)[number], Prisma.Decimal>;
const numeric = z.string().regex(/^\d{1,16}(?:\.\d{1,2})?$/);
const snapshot = z.object({
  scheme: z.literal("REGULAR"),
  supplierGstin: gstin,
  supplierStateCode: stateCode,
  recipientGstin: gstin.nullable(),
  placeOfSupplyStateCode: stateCode,
  transactionType: z.enum(["B2B", "B2C"]),
  taxType: z.enum(["CGST_SGST", "CGST_UTGST", "IGST"]),
  totals: z.object({ taxableValue: numeric, cgst: numeric, sgst: numeric, utgst: numeric, igst: numeric }),
  reviewReasons: z.array(z.string()).default([]),
});
type Snapshot = z.infer<typeof snapshot>;

const itemSelect = {
  hsnCode: true, gstRate: true, gstTaxableValue: true,
  cgstAmount: true, sgstAmount: true, utgstAmount: true, igstAmount: true,
} satisfies Prisma.PurchaseItemSelect;
const documentSelect = {
  id: true, date: true, number: true, status: true, partyName: true, total: true, tax: true, postedAt: true,
  gstSnapshot: true, items: { select: itemSelect },
} satisfies Prisma.PurchaseSelect;
type GstDocument = Omit<Prisma.PurchaseGetPayload<{ select: typeof documentSelect }>, "partyName"> & {
  partyName: string | null;
};
type GstItem = GstDocument["items"][number];

function emptyTax(): TaxParts {
  return { taxableValue: new Decimal(0), cgst: new Decimal(0), sgst: new Decimal(0), utgst: new Decimal(0), igst: new Decimal(0) };
}

function addTax(target: TaxParts, values: TaxParts) {
  for (const key of taxKeys) target[key] = target[key].plus(values[key].toString());
}
function taxView(parts: TaxParts) {
  const { taxableValue, cgst, sgst, utgst, igst } = parts;
  return { taxableValue: taxableValue.toFixed(2), cgst: cgst.toFixed(2), sgst: sgst.toFixed(2), utgst: utgst.toFixed(2), igst: igst.toFixed(2) };
}
const outputTax = ({ cgst, sgst, utgst, igst }: TaxParts) => cgst.plus(sgst).plus(utgst).plus(igst);

function itemTax(item: GstItem) {
  const { gstTaxableValue, cgstAmount, sgstAmount, utgstAmount, igstAmount } = item;
  if (!item.hsnCode || !item.gstRate || !gstTaxableValue || !cgstAmount || !sgstAmount || !utgstAmount || !igstAmount) return null;
  return { taxableValue: gstTaxableValue, cgst: cgstAmount, sgst: sgstAmount, utgst: utgstAmount, igst: igstAmount };
}

function reportDocument(document: GstDocument, totals: TaxParts) {
  const parsed = snapshot.safeParse(document.gstSnapshot);
  if (!parsed.success || !document.items.length) return null;
  const data = parsed.data;
  if (data.supplierGstin.slice(0, 2) !== data.supplierStateCode
    || (data.recipientGstin && data.recipientGstin.slice(0, 2) !== data.placeOfSupplyStateCode)
    || (data.transactionType === "B2B") !== (data.recipientGstin !== null)) return null;
  for (const item of document.items) {
    const parts = itemTax(item);
    if (!parts) return null;
    addTax(totals, parts);
  }
  return taxKeys.every(key => totals[key].eq(data.totals[key])) && outputTax(totals).eq(document.tax) ? data : null;
}

type HsnRow = {
  hsnCode: string; gstRate: string; transactionType: Snapshot["transactionType"]; tax: TaxParts;
};

function addHsn(rows: Map<string, HsnRow>, document: GstDocument, details: Snapshot) {
  for (const item of document.items) {
    const tax = itemTax(item);
    if (!tax || !item.hsnCode || !item.gstRate) continue;
    const gstRate = item.gstRate.toString();
    const key = `${details.transactionType}:${item.hsnCode}:${gstRate}`;
    const row = rows.get(key) ?? { hsnCode: item.hsnCode, gstRate, transactionType: details.transactionType, tax: emptyTax() };
    addTax(row.tax, tax);
    rows.set(key, row);
  }
}

function register(rows: GstDocument[], gstin: string | null, direction: "outward" | "inward") {
  const total = emptyTax();
  const b2b = emptyTax();
  const b2c = emptyTax();
  const hsn = new Map<string, HsnRow>();
  let incomplete = 0;
  let cancelled = 0;
  let needsReview = 0;
  let b2bCount = 0;
  let b2cCount = 0;
  let candidateTax = new Decimal(0);
  let candidateCount = 0;
  let recordedTax = new Decimal(0);
  const entries = rows.map(document => {
    const tax = emptyTax();
    const details = reportDocument(document, tax);
    const reviewReasons = details ? [...details.reviewReasons] : ["GST breakdown or classification is incomplete"];
    const matchesRegistration = !!details && !!gstin
      && (direction === "inward" ? details.recipientGstin : details.supplierGstin) === gstin;
    if (details && !matchesRegistration)
      reviewReasons.push("Document GSTIN differs from the current business GSTIN. Check the registration and period.");
    if (document.status === "CANCELLED") {
      cancelled++;
      reviewReasons.push(document.postedAt
        ? "Cancelled document. Excluded from preparation totals."
        : "Cancelled draft. Never posted.");
    } else {
      recordedTax = recordedTax.plus(document.tax.toString());
      if (!details) incomplete++;
      else {
        if (reviewReasons.length) needsReview++;
        addTax(total, tax);
        addHsn(hsn, document, details);
        if (details.transactionType === "B2B") {
          addTax(b2b, tax);
          b2bCount++;
          if (direction === "inward" && matchesRegistration && !reviewReasons.length) {
            candidateCount++;
            candidateTax = candidateTax.plus(outputTax(tax));
          }
        } else {
          b2cCount++;
          addTax(b2c, tax);
        }
      }
    }
    return {
      id: document.id, number: document.number, date: isoDate(document.date), status: document.status,
      partyName: document.partyName, total: document.total.toFixed(2), recordedTax: document.tax.toFixed(2),
      completeness: details ? "COMPLETE" : "INCOMPLETE",
      supplierGstin: details?.supplierGstin ?? null, recipientGstin: details?.recipientGstin ?? null,
      placeOfSupplyStateCode: details?.placeOfSupplyStateCode ?? null, transactionType: details?.transactionType ?? null,
      tax: details ? taxView(tax) : null, reviewReasons,
    };
  });
  const summary = [...hsn.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([, { tax, ...item }]) => ({ ...item, ...taxView(tax) }));
  return { entries, incomplete, cancelled, needsReview, b2bCount, b2cCount, b2b, b2c, total, summary, recordedTax, candidateCount, candidateTax };
}

export function createComplianceRouter() {
  const router = Router();
  const path = "/:businessId/compliance";
  registerTasks(router, path + "/tasks");

  router.get(path + "/register.csv", ...read, async (req, res) => {
    const params = z.strictObject({ kind: z.enum(["sales", "purchases"]),
      from: isoDateSchema.optional(), to: isoDateSchema.optional(), taxPeriod: taxPeriodSchema.optional() }).parse(req.query);
    const period = reportPeriod(reportQuery.parse({ from: params.from, to: params.to, taxPeriod: params.taxPeriod }));
    const target = scope(req);
    const where = { ...target, date: { gte: toDate(period.from), lte: toDate(period.to) },
      status: { in: ["POSTED", "CANCELLED"] } } satisfies Prisma.PurchaseWhereInput;
    const business = await prisma.business.findFirst({ where: { id: target.businessId, ...target.business },
      select: { gstNumber: true } });
    if (!business) throw new AppError("Business not found", 404);
    csvHeaders(res, `caflow-gst-${params.kind}-${period.from}-${period.to}.csv`);
    await csvRow(res, ["Document number", "Date", "Status", "GST record", "Party", "Supplier GSTIN", "Recipient GSTIN",
      "Supply state", "Transaction type", "Document total", "Recorded tax", "Taxable value", "CGST", "SGST", "UTGST", "IGST", "Review notes"]);
    await prisma.$transaction(async tx => {
      let cursor: string | undefined;
      for (;;) {
        const options = { where, select: documentSelect, orderBy: [{ date: "desc" }, { id: "desc" }] as Prisma.PurchaseOrderByWithRelationInput[],
          take: 200, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) };
        const documents = params.kind === "sales" ? await tx.salesInvoice.findMany(options) : await tx.purchase.findMany(options);
        if (!documents.length) return;
        const rows = register(documents, business.gstNumber, params.kind === "sales" ? "outward" : "inward").entries;
        for (const row of rows) if (!await csvRow(res, [row.number, row.date, row.status, row.completeness,
          row.partyName ?? "", row.supplierGstin ?? "", row.recipientGstin ?? "", row.placeOfSupplyStateCode ?? "",
          row.transactionType ?? "", row.total, row.recordedTax, ...taxKeys.map(key => row.tax?.[key] ?? ""),
          row.reviewReasons.join("; ")])) return;
        if (documents.length < 200 || res.destroyed) return;
        cursor = documents.at(-1)!.id;
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120000 });
    res.end();
  });

  router.get(path + "/report", ...read, async (req, res) => {
    const period = reportPeriod(reportQuery.parse(req.query));
    const target = scope(req);
    const where = {
      ...target,
      date: { gte: toDate(period.from), lte: toDate(period.to) },
      status: { in: ["POSTED", "CANCELLED"] },
    } satisfies Prisma.PurchaseWhereInput;
    const orderBy = [{ date: "desc" }, { id: "desc" }] satisfies Prisma.PurchaseOrderByWithRelationInput[];
    const [business, sales, purchases] = await prisma.$transaction([
      prisma.business.findFirst({
        where: { id: target.businessId, ...target.business },
        select: { gstNumber: true, gstRegistrationStatus: true, gstScheme: true },
      }),
      prisma.salesInvoice.findMany({ where, select: documentSelect, orderBy, take: 2001 }),
      prisma.purchase.findMany({ where, select: documentSelect, orderBy, take: 2001 }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!business) throw new AppError("Business not found", 404);
    if (sales.length > 2000 || purchases.length > 2000)
      throw new AppError("GST register exceeds 2000 documents. Select a shorter period; totals were not truncated.", 400);
    const outward = register(sales, business.gstNumber, "outward");
    const inward = register(purchases, business.gstNumber, "inward");
    const regular = business.gstRegistrationStatus === "REGISTERED" && business.gstScheme === "REGULAR" && !!business.gstNumber;
    const output = outputTax(outward.total).toFixed(2);
    const hasPostedSales = outward.entries.some(document => document.status === "POSTED");
    const indicativeTaxLiability = regular && hasPostedSales && !outward.incomplete && !outward.needsReview ? output : null;
    const potentialInputTaxCredit = regular && inward.candidateCount ? inward.candidateTax.toFixed(2) : null;
    const warnings = [
      "Preparation summary only. Reconcile with portal records and seek professional review before filing.",
      "Potential input tax credit is a review candidate. Check invoice evidence, eligibility, reversals and GSTR-2B before claiming.",
      "Indicative liability is gross output GST on supported records before credits or other adjustments.",
    ];
    if (!regular) warnings.push("The current GST profile is unregistered, incomplete or uses an unsupported scheme.");
    if (outward.incomplete || inward.incomplete)
      warnings.push("Incomplete records are shown separately and excluded from structured GST totals.");
    if (outward.needsReview || inward.needsReview)
      warnings.push("Structured totals include flagged records. Check zero-rate supply classifications and registration changes before filing.");
    const summary = {
      sales: taxView(outward.total), purchases: taxView(inward.total), b2b: taxView(outward.b2b), b2c: taxView(outward.b2c),
      b2bCount: outward.b2bCount, b2cCount: outward.b2cCount,
      recordedPurchaseTax: inward.recordedTax.toFixed(2), potentialInputTaxCredit, verifiedInputTaxCredit: null,
      indicativeTaxLiability, outputTax: output, incompleteSales: outward.incomplete, incompletePurchases: inward.incomplete,
      cancelledSales: outward.cancelled, cancelledPurchases: inward.cancelled,
      reviewSales: outward.incomplete + outward.needsReview, reviewPurchases: inward.incomplete + inward.needsReview,
    };
    res.json({ success: true, data: {
      period, sales: outward.entries, purchases: inward.entries, summary,
      hsn: outward.summary, purchaseHsn: inward.summary,
      gstr1: { b2b: summary.b2b, b2c: summary.b2c, b2bCount: summary.b2bCount, b2cCount: summary.b2cCount, hsn: outward.summary },
      gstr3b: { outward: summary.sales, recordedInward: summary.purchases, potentialInputTaxCredit, indicativeTaxLiability },
      warnings,
    } });
  });
  return router;
}
