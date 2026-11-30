import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../middleware/errorHandler.js";
import { recordStockMovement } from "../catalogue/inventory.service.js";
import type { purchaseInput } from "./commerce.validation.js";
import type { GstContext } from "./gst.service.js";

type Items = z.infer<typeof purchaseInput>["items"];
export type DocumentKind = "purchase" | "sale";
type Tx = Prisma.TransactionClient;
const Decimal = Prisma.Decimal.clone({ precision: 48, rounding: Prisma.Decimal.ROUND_HALF_UP });
const moneyLimit = new Decimal("9999999999999999.99");
const itemSelect = {
  id: true, variantId: true, productName: true, sku: true, size: true, color: true, unit: true,
  quantity: true, unitPrice: true, discount: true, taxRate: true, taxName: true,
  subtotal: true, tax: true, total: true,
  hsnCode: true, gstRate: true, gstTaxableValue: true, cgstAmount: true, sgstAmount: true,
  utgstAmount: true, igstAmount: true,
} satisfies Prisma.PurchaseItemSelect;

export const documentSelect = {
  id: true, number: true, date: true, status: true, notes: true, partyName: true,
  subtotal: true, discount: true, tax: true, total: true, postedAt: true, cancelledAt: true, gstSnapshot: true,
};
export const lineItems = { orderBy: { position: "asc" }, select: itemSelect } as const;
export const purchaseSelect = { ...documentSelect, supplierId: true, items: lineItems } satisfies Prisma.PurchaseSelect;
export const salesSelect = { ...documentSelect, customerId: true, items: lineItems } satisfies Prisma.SalesInvoiceSelect;

export function dateOnly<T extends { date: Date }>(document: T) {
  return { ...document, date: document.date.toISOString().slice(0, 10) };
}

const roundMoney = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export async function prepareItems(tx: Tx, businessId: string, input: Items, gst: GstContext | null) {
  const ids = [...new Set(input.map(item => item.variantId))];
  const variants = await tx.productVariant.findMany({
    where: { id: { in: ids }, businessId, product: { active: true } },
    select: { id: true, sku: true, size: true, color: true, product: { select: {
      name: true, unit: true, hsnCode: true, gstRate: true,
    } } },
  });
  if (variants.length !== ids.length) throw new AppError("Active variant not found", 404);
  const byId = new Map(variants.map(variant => [variant.id, variant]));
  const items = input.map((item, position) => {
    const variant = byId.get(item.variantId)!;
    const quantity = new Decimal(item.quantity);
    const unitPrice = new Decimal(item.unitPrice);
    const discount = new Decimal(item.discount ?? 0);
    const subtotal = roundMoney(quantity.times(unitPrice));
    if (discount.gt(subtotal)) throw new AppError("Line discount cannot exceed the subtotal", 400);
    const net = subtotal.minus(discount);
    const hsnCode = item.hsnCode === undefined ? variant.product.hsnCode : item.hsnCode;
    const gstRate = item.gstRate === undefined ? variant.product.gstRate
      : item.gstRate === null ? null : new Decimal(item.gstRate);
    if (gst && (!hsnCode || gstRate === null)) throw new AppError("GST requires an HSN code and rate on every line", 400);
    if (gst && (item.taxRate !== undefined || item.taxName)) {
      throw new AppError("GST calculation and manual tax cannot be used together", 400);
    }
    const taxRate = gst && gstRate !== null ? gstRate : new Decimal(item.taxRate ?? 0);
    const unsplit = net.times(taxRate).div(100);
    const zero = new Decimal(0);
    // Round each applicable tax component independently to the nearest paise.
    const split = gst && gst.taxType !== "IGST" ? roundMoney(unsplit.div(2)) : zero;
    const cgstAmount = gst ? split : null;
    const sgstAmount = gst ? gst.taxType === "CGST_SGST" ? split : zero : null;
    const utgstAmount = gst ? gst.taxType === "CGST_UTGST" ? split : zero : null;
    const igstAmount = gst ? gst.taxType === "IGST" ? roundMoney(unsplit) : zero : null;
    const tax = gst ? split.times(2).plus(igstAmount ?? 0) : roundMoney(unsplit);
    return {
      variantId: variant.id, position, productName: variant.product.name, sku: variant.sku,
      size: variant.size, color: variant.color, unit: variant.product.unit,
      quantity, unitPrice, discount, taxRate, taxName: gst ? "GST" : item.taxName,
      subtotal, tax, total: net.plus(tax),
      hsnCode, gstRate, gstTaxableValue: gst ? net : null, cgstAmount, sgstAmount, utgstAmount, igstAmount,
    };
  });
  const amounts = items.reduce((sum, item) => ({
    subtotal: sum.subtotal.plus(item.subtotal), discount: sum.discount.plus(item.discount),
    tax: sum.tax.plus(item.tax), total: sum.total.plus(item.total),
  }), { subtotal: new Decimal(0), discount: new Decimal(0), tax: new Decimal(0), total: new Decimal(0) });
  if (Object.values(amounts).some(value => value.gt(moneyLimit)))
    throw new AppError("Document amounts exceed their supported limits", 400);
  const taxTotals = (key: "gstTaxableValue" | "cgstAmount" | "sgstAmount" | "utgstAmount" | "igstAmount") =>
    items.reduce((sum, item) => sum.plus(item[key] ?? 0), new Decimal(0)).toFixed(2);
  const gstSnapshot = gst ? {
    ...gst,
    totals: { taxableValue: taxTotals("gstTaxableValue"), cgst: taxTotals("cgstAmount"),
      sgst: taxTotals("sgstAmount"), utgst: taxTotals("utgstAmount"), igst: taxTotals("igstAmount") },
    reviewReasons: items.some(item => item.gstRate?.isZero())
      ? ["Confirm the supply classification for zero-rate lines"] : [],
  } : Prisma.DbNull;
  return { items, amounts, gstSnapshot };
}

export async function partySnapshot(tx: Tx, kind: DocumentKind, businessId: string, partyId: string | null) {
  if (!partyId) return null;
  const where = { businessId, id: partyId, active: true };
  const select = { name: true };
  const party = kind === "purchase" ? await tx.supplier.findFirst({ where, select })
    : await tx.customer.findFirst({ where, select });
  if (!party) throw new AppError("Active contact not found", 404);
  return party.name;
}

export function newDocumentNumber(kind: DocumentKind) {
  return (kind === "purchase" ? "PUR-" : "INV-") + randomUUID().toUpperCase();
}

export async function documentTransaction<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new AppError("Document number already exists in this business", 409);
      if (error.code === "P2034") throw new AppError("Concurrent document update, retry the operation", 409);
      if (error.code === "P2003" || error.code === "P2025") throw new AppError("Document reference not found", 404);
    }
    throw error;
  }
}

export async function moveDocumentStock(
  tx: Tx, kind: DocumentKind, action: "post" | "cancel", businessId: string, actorId: string,
  document: { id: string; number: string; items: {
    variantId: string; quantity: Prisma.Decimal; subtotal: Prisma.Decimal; discount: Prisma.Decimal;
  }[] },
) {
  const totals = new Map<string, { quantity: Prisma.Decimal; net: Prisma.Decimal }>();
  for (const { variantId, quantity, subtotal, discount } of document.items) {
    const previous = totals.get(variantId);
    totals.set(variantId, {
      quantity: (previous?.quantity ?? new Decimal(0)).plus(quantity),
      net: (previous?.net ?? new Decimal(0)).plus(subtotal).minus(discount),
    });
  }
  const reversal = action === "cancel";
  const type = kind === "purchase" ? reversal ? "PURCHASE_RETURN" : "PURCHASE"
    : reversal ? "SALE_RETURN" : "SALE";
  const addition = kind === "purchase" ? !reversal : reversal;
  let cogs: Prisma.Decimal | null = new Decimal(0);
  // All documents acquire inventory row locks in the same variant order.
  for (const variantId of [...totals.keys()].sort()) {
    const { quantity, net } = totals.get(variantId)!;
    let incomingCost: Prisma.Decimal | null | undefined = addition ? net : undefined;
    if (type === "SALE_RETURN") {
      const original = await tx.stockMovement.findFirst({
        where: { businessId, variantId, documentId: document.id, type: "SALE" },
        select: { costAmount: true },
      });
      incomingCost = original?.costAmount ?? null;
    }
    const { costAmount } = await recordStockMovement(tx, {
      businessId, variantId, actorId, type, delta: addition ? quantity : quantity.negated(),
      reason: `${reversal ? "Cancellation of " : ""}${kind} ${document.number} (${document.id})`,
      allowArchivedForReversal: reversal, documentId: document.id, incomingCost,
    });
    if (type === "SALE") cogs = cogs !== null && costAmount !== null ? cogs.plus(costAmount) : null;
  }
  if (type === "SALE") await tx.salesInvoice.update({
    where: { businessId_id: { businessId, id: document.id } }, data: { costOfGoodsSold: cogs },
  });
}
