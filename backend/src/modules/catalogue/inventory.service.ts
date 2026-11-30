import { Prisma, type StockMovementType } from "../../generated/prisma/client.js";
import { businessPermissions } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";

const maximumStock = new Prisma.Decimal("99999999999.999");
const maximumValue = new Prisma.Decimal("999999999999999999999999.99999999");
const Cost = Prisma.Decimal.clone({ precision: 48, rounding: Prisma.Decimal.ROUND_HALF_UP });
const costScale = 8;
const additions = new Set<StockMovementType>(["OPENING", "STOCK_IN", "PURCHASE", "SALE_RETURN"]);
const deductions = new Set<StockMovementType>(["STOCK_OUT", "SALE", "PURCHASE_RETURN"]);
const zeroCost = new Cost(0);

type Movement = {
  businessId: string;
  variantId: string;
  actorId: string;
  type: StockMovementType;
  delta: Prisma.Decimal;
  reason: string;
  allowArchivedForReversal?: boolean;
  documentId?: string;
  // Undefined uses the existing average; null explicitly means the receipt cost is unknown.
  incomingCost?: Prisma.Decimal | null;
  requiresCostPermission?: boolean;
};

export const movementSelect = {
  id: true, variantId: true, type: true, quantity: true, balanceAfter: true, reason: true, createdAt: true,
  createdBy: { select: { id: true, name: true } },
  variant: { select: { id: true, sku: true, product: { select: { id: true, name: true } } } },
} satisfies Prisma.StockMovementSelect;

export function averageUnitCost(value: Prisma.Decimal | null, stock: Prisma.Decimal) {
  return value && stock.gt(0)
    ? new Cost(value.toString()).div(stock.toString()).toDecimalPlaces(costScale)
    : null;
}

export function receiptValue(stock: Prisma.Decimal, unitCost: string) {
  return new Cost(stock.toString()).times(unitCost);
}

/** Call with the transaction client for the enclosing business operation. */
export async function recordStockMovement(tx: Prisma.TransactionClient, movement: Movement) {
  const { businessId, variantId, actorId, type, delta, reason, allowArchivedForReversal, incomingCost, documentId } = movement;
  if (!delta.isFinite() || delta.decimalPlaces() > 3 || delta.abs().gt(maximumStock) || delta.isZero()
    || (additions.has(type) && delta.isNegative()) || (deductions.has(type) && delta.isPositive())) {
    throw new AppError("Invalid stock movement quantity", 400);
  }
  if (incomingCost && (!incomingCost.isFinite() || incomingCost.lt(0) || incomingCost.gt(maximumValue)))
    throw new AppError("Invalid stock receipt cost", 400);
  const roles = type === "PURCHASE" || type === "PURCHASE_RETURN" ? businessPermissions.managePurchases
    : type === "SALE_RETURN" ? businessPermissions.cancelSales
      : movement.requiresCostPermission ? businessPermissions.editInventoryCost : businessPermissions.manageCatalogue;
  const scope = {
    id: variantId,
    businessId,
    product: {
      active: allowArchivedForReversal && (type === "SALE_RETURN" || type === "PURCHASE_RETURN")
        ? undefined : true,
      business: { members: { some: { userId: actorId, role: { in: roles } } } },
    },
  };
  const [updated] = await tx.productVariant.updateManyAndReturn({
    where: {
      ...scope,
      currentStock: type === "OPENING" ? { equals: 0 } : delta.isNegative()
        ? { gte: delta.abs() }
        : { lte: maximumStock.minus(delta) },
    },
    data: { currentStock: { increment: delta } },
    select: { currentStock: true, inventoryValue: true },
  });
  if (!updated) {
    const available = await tx.productVariant.findFirst({ where: scope, select: { id: true } });
    if (!available) throw new AppError("Active variant not found", 404);
    if (type === "OPENING") throw new AppError("Opening stock requires an empty balance", 409);
    throw new AppError(delta.isNegative() ? "Insufficient stock" : "Stock balance exceeds its allowed limit", 409);
  }
  // The stock update locks the variant until commit. Its unchanged value is
  // the pre-movement valuation, even when a competing writer was queued.
  const quantity = new Cost(delta.toString()).abs();
  const before = new Cost(updated.currentStock.toString()).minus(delta.toString());
  const value = before.isZero() ? zeroCost
    : updated.inventoryValue === null ? null : new Cost(updated.inventoryValue.toString());
  const costAmount = delta.isPositive() && incomingCost !== undefined
    ? incomingCost?.toDecimalPlaces(costScale, Prisma.Decimal.ROUND_HALF_UP) ?? null
    : value !== null && before.gt(0) ? value.times(quantity).div(before).toDecimalPlaces(costScale) : null;
  const inventoryValueAfter = updated.currentStock.isZero() ? zeroCost
    : value === null || costAmount === null ? null
      : delta.isPositive() ? value.plus(costAmount.toString()) : value.minus(costAmount.toString());
  if (inventoryValueAfter !== null && inventoryValueAfter.gt(maximumValue))
    throw new AppError("Stock valuation exceeds its allowed limit", 409);
  await tx.productVariant.update({
    where: { businessId_id: { businessId, id: variantId } }, data: { inventoryValue: inventoryValueAfter },
  });
  const entry = await tx.stockMovement.create({
    data: {
      businessId, variantId, createdById: actorId, type, quantity: delta,
      balanceAfter: updated.currentStock, reason, documentId, costAmount, inventoryValueAfter,
      unitCost: costAmount === null ? null : new Cost(costAmount.toString()).div(quantity).toDecimalPlaces(costScale),
    },
    select: { ...movementSelect, costAmount: true },
  });
  const { costAmount: recordedCost, ...stockMovement } = entry;
  return { stockMovement, costAmount: recordedCost };
}
