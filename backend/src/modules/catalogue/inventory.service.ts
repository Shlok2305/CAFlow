import { Prisma, type StockMovementType } from "../../generated/prisma/client.js";
import { businessPermissions } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";

const maximumStock = new Prisma.Decimal("99999999999.999");
const additions = new Set<StockMovementType>(["OPENING", "STOCK_IN", "PURCHASE", "SALE_RETURN"]);
const deductions = new Set<StockMovementType>(["STOCK_OUT", "SALE", "PURCHASE_RETURN"]);

type Movement = {
  businessId: string;
  variantId: string;
  actorId: string;
  type: StockMovementType;
  delta: Prisma.Decimal;
  reason: string;
  allowArchivedForReversal?: boolean;
};

export const movementSelect = {
  id: true, variantId: true, type: true, quantity: true, balanceAfter: true, reason: true, createdAt: true,
  createdBy: { select: { id: true, name: true } },
  variant: { select: { id: true, sku: true, product: { select: { id: true, name: true } } } },
} satisfies Prisma.StockMovementSelect;

/** Call with the transaction client for the enclosing business operation. */
export async function recordStockMovement(tx: Prisma.TransactionClient, movement: Movement) {
  const { businessId, variantId, actorId, type, delta, reason, allowArchivedForReversal } = movement;
  if (!delta.isFinite() || delta.decimalPlaces() > 3 || delta.abs().gt(maximumStock) || delta.isZero()
    || (additions.has(type) && delta.isNegative()) || (deductions.has(type) && delta.isPositive())) {
    throw new AppError("Invalid stock movement quantity", 400);
  }
  const scope = {
    id: variantId,
    businessId,
    product: {
      active: allowArchivedForReversal && (type === "SALE_RETURN" || type === "PURCHASE_RETURN")
        ? undefined : true,
      business: { members: { some: { userId: actorId, role: { in: businessPermissions.manageCatalogue } } } },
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
    select: { currentStock: true },
  });
  if (!updated) {
    const available = await tx.productVariant.findFirst({ where: scope, select: { id: true } });
    if (!available) throw new AppError("Active variant not found", 404);
    if (type === "OPENING") throw new AppError("Opening stock requires an empty balance", 409);
    throw new AppError(delta.isNegative() ? "Insufficient stock" : "Stock balance exceeds its allowed limit", 409);
  }
  return tx.stockMovement.create({
    data: {
      businessId, variantId, createdById: actorId, type, quantity: delta,
      balanceAfter: updated.currentStock, reason,
    },
    select: movementSelect,
  });
}
