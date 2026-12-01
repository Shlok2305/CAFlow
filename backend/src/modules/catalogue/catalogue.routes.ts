import { Router, type Request, type Response } from "express";
import type { z } from "zod";
import { Prisma, type BusinessRole } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import { authenticate } from "../../middleware/authenticate.js";
import { businessPermissions, requireBusinessPermission } from "../../middleware/businessAccess.js";
import { AppError } from "../../middleware/errorHandler.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";
import {
  categoryInput, categoryQuery, id, inventoryQuery, movementInput, movementQuery,
  productCreate, productQuery, productUpdate, variantCreate, variantUpdate,
} from "./catalogue.validation.js";
import { averageUnitCost, movementSelect, receiptValue, recordStockMovement } from "./inventory.service.js";

const prefix = "/:businessId";
const read = [authenticate, requireBusinessPermission("view")];
const write = [authenticate, trustedOrigin(), requireBusinessPermission("manageCatalogue")];
const categorySelect = { id: true, name: true, active: true } satisfies Prisma.CategorySelect;
const activeFilter = (value: "true" | "false" | "all") => value === "all" ? undefined : value === "true";
const includes = (contains: string) => ({ contains, mode: "insensitive" as const });
const pageArgs = ({ page, pageSize }: { page: number; pageSize: number }) => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});

function reply(res: Response, data: unknown, status = 200) {
  res.status(status).json({ success: true, data });
}

function pageReply(res: Response, data: unknown[], total: number, { page, pageSize }: { page: number; pageSize: number }) {
  res.json({ success: true, data, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
}

function scope(req: Request, includesVariantCost = false) {
  const { id: businessId, userId, allowedRoles, role } = req.businessAccess!;
  const roles = includesVariantCost && businessPermissions.viewInventoryCost.includes(role)
    ? allowedRoles.filter(allowed => businessPermissions.viewInventoryCost.includes(allowed))
    : allowedRoles;
  return { businessId, business: { members: { some: { userId, role: { in: roles } } } } };
}

function variantSelect(role: BusinessRole) {
  return {
    id: true, sku: true, size: true, color: true, barcode: true,
    purchaseCost: businessPermissions.viewInventoryCost.includes(role),
    inventoryValue: businessPermissions.viewInventoryCost.includes(role),
    sellingPrice: true, currentStock: true, lowStockThreshold: true,
  } satisfies Prisma.ProductVariantSelect;
}

function withAverageCost<T extends { inventoryValue?: Prisma.Decimal | null; currentStock: Prisma.Decimal }>(variant: T) {
  return variant.inventoryValue === undefined ? variant : {
    ...variant, averageUnitCost: averageUnitCost(variant.inventoryValue, variant.currentStock),
  };
}

function withVariantCosts<T extends { variants: Parameters<typeof withAverageCost>[0][] }>(product: T) {
  return { ...product, variants: product.variants.map(withAverageCost) };
}

function productSelect(role: BusinessRole) {
  return {
    id: true, name: true, description: true, categoryId: true, unit: true, active: true,
    hsnCode: true, gstRate: true,
    category: { select: { id: true, name: true } },
    variants: { select: variantSelect(role), orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  } satisfies Prisma.ProductSelect;
}

const normalize = (value: string | null | undefined) =>
  value?.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ?? "";
const combinationKey = (size?: string | null, color?: string | null) =>
  JSON.stringify([normalize(size), normalize(color)]);

type VariantInput = z.infer<typeof variantCreate>;
type VariantPatch = z.infer<typeof variantUpdate>;

function checkCost(role: BusinessRole, variant: VariantInput | VariantPatch) {
  if (variant.purchaseCost !== undefined && !businessPermissions.editInventoryCost.includes(role))
    throw new AppError("Permission denied for purchase cost", 403);
}

async function withConflicts<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new AppError("SKU or variant combination already exists", 409);
      if (error.code === "P2025" || error.code === "P2003") throw new AppError("Catalogue record not found", 404);
      if (error.code === "P2034") throw new AppError("Catalogue record changed concurrently. Try again", 409);
    }
    throw error;
  }
}

async function requireCategory(tx: Prisma.TransactionClient, businessId: string, categoryId?: string | null) {
  if (!categoryId) return;
  const category = await tx.category.findFirst({ where: { id: categoryId, businessId, active: true }, select: { id: true } });
  if (!category) throw new AppError("Active category not found", 404);
}

async function addVariant(tx: Prisma.TransactionClient, req: Request, productId: string, input: VariantInput) {
  const { id: businessId, userId: actorId } = req.businessAccess!;
  const { openingStock, ...details } = input;
  const { id: variantId } = await tx.productVariant.create({
    data: {
      ...details, businessId, productId, skuKey: normalize(input.sku),
      combinationKey: combinationKey(input.size, input.color),
    },
    select: { id: true },
  });
  if (openingStock && Number(openingStock) > 0) {
    const delta = new Prisma.Decimal(openingStock);
    await recordStockMovement(tx, {
      businessId, variantId, actorId, type: "OPENING", reason: "Opening stock", delta,
      incomingCost: input.purchaseCost === undefined ? null : receiptValue(delta, input.purchaseCost),
      requiresCostPermission: input.purchaseCost !== undefined,
    });
  }
  return variantId;
}

function checkRetailVariant(businessType: "RETAIL" | "CLOTHING", variants: VariantInput[] | VariantPatch[]) {
  if (businessType === "RETAIL" && (variants.length !== 1 || variants.some(item => item.size || item.color)))
    throw new AppError("Retail products require one default variant without size or colour", 400);
}

function productWhere(req: Request, query: z.infer<typeof productQuery>): Prisma.ProductWhereInput {
  const term = query.q ? includes(query.q) : undefined;
  return {
    ...scope(req, true), active: activeFilter(query.active), categoryId: query.categoryId,
    OR: term ? [
      { name: term }, { description: term },
      { variants: { some: { OR: [{ sku: term }, { barcode: term }] } } },
    ] : undefined,
  };
}

export function createCatalogueRouter() {
  const router = Router();

  router.get(prefix + "/categories", ...read, async (req, res) => {
    const query = categoryQuery.parse(req.query);
    const where = { ...scope(req), active: activeFilter(query.active), name: query.q ? includes(query.q) : undefined };
    const [items, total] = await prisma.$transaction([
      prisma.category.findMany({ where, select: categorySelect, orderBy: [{ name: "asc" }, { id: "asc" }], ...pageArgs(query) }),
      prisma.category.count({ where }),
    ]);
    pageReply(res, items, total, query);
  });

  router.post(prefix + "/categories", ...write, async (req, res) => {
    const data = categoryInput.parse(req.body);
    const category = await prisma.category.create({
      data: { ...data, businessId: req.businessAccess!.id }, select: categorySelect,
    });
    reply(res, category, 201);
  });

  router.patch(prefix + "/categories/:categoryId", ...write, async (req, res) => {
    const categoryId = id.parse(req.params.categoryId);
    const data = categoryInput.parse(req.body);
    const category = await withConflicts(() => prisma.category.update({
      where: { id: categoryId, ...scope(req), active: true }, data, select: categorySelect,
    }));
    reply(res, category);
  });

  router.delete(prefix + "/categories/:categoryId", ...write, async (req, res) => {
    const categoryId = id.parse(req.params.categoryId);
    const category = await withConflicts(() => prisma.category.update({
      where: { id: categoryId, ...scope(req) }, data: { active: false }, select: categorySelect,
    }));
    reply(res, category);
  });

  router.get(prefix + "/products", ...read, async (req, res) => {
    const query = productQuery.parse(req.query);
    const where = productWhere(req, query);
    const [items, total] = await prisma.$transaction([
      prisma.product.findMany({
        where, select: productSelect(req.businessAccess!.role),
        orderBy: [{ name: "asc" }, { id: "asc" }], ...pageArgs(query),
      }),
      prisma.product.count({ where }),
    ]);
    pageReply(res, items.map(withVariantCosts), total, query);
  });

  router.post(prefix + "/products", ...write, async (req, res) => {
    const { variants, ...details } = productCreate.parse(req.body);
    const { id: businessId, role } = req.businessAccess!;
    for (const variant of variants) checkCost(role, variant);
    const product = await withConflicts(() => prisma.$transaction(async tx => {
      const business = await tx.business.findUnique({
        where: { id: businessId, ...scope(req, true).business }, select: { businessType: true },
      });
      if (!business) throw new AppError("Business not found", 404);
      checkRetailVariant(business.businessType, variants);
      await requireCategory(tx, businessId, details.categoryId);
      const created = await tx.product.create({ data: { ...details, businessId }, select: { id: true } });
      for (const variant of variants) await addVariant(tx, req, created.id, variant);
      await recordAudit(tx, req, { businessId, action: "product.create", entityType: "Product", entityId: created.id });
      return tx.product.findUniqueOrThrow({ where: { id: created.id, ...scope(req, true) }, select: productSelect(role) });
    }));
    reply(res, withVariantCosts(product), 201);
  });

  router.get(prefix + "/products/:productId", ...read, async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: id.parse(req.params.productId), ...scope(req, true) },
      select: productSelect(req.businessAccess!.role),
    });
    if (!product) throw new AppError("Product not found", 404);
    reply(res, withVariantCosts(product));
  });

  router.patch(prefix + "/products/:productId", ...write, async (req, res) => {
    const data = productUpdate.parse(req.body);
    const where = { id: id.parse(req.params.productId), ...scope(req, true), active: true };
    const product = await withConflicts(() => prisma.$transaction(async tx => {
      const existing = await tx.product.findUniqueOrThrow({ where, select: { categoryId: true } });
      if (data.categoryId !== existing.categoryId)
        await requireCategory(tx, req.businessAccess!.id, data.categoryId);
      const updated = await tx.product.update({ where, data, select: productSelect(req.businessAccess!.role) });
      await recordAudit(tx, req, { businessId: req.businessAccess!.id, action: "product.update", entityType: "Product", entityId: updated.id });
      return updated;
    }));
    reply(res, withVariantCosts(product));
  });

  router.delete(prefix + "/products/:productId", ...write, async (req, res) => {
    const product = await withConflicts(() => prisma.$transaction(async tx => {
      const updated = await tx.product.update({ where: { id: id.parse(req.params.productId), ...scope(req, true) },
        data: { active: false }, select: productSelect(req.businessAccess!.role) });
      await recordAudit(tx, req, { businessId: req.businessAccess!.id, action: "product.archive", entityType: "Product", entityId: updated.id });
      return updated;
    }));
    reply(res, withVariantCosts(product));
  });

  router.post(prefix + "/products/:productId/variants", ...write, async (req, res) => {
    const data = variantCreate.parse(req.body);
    const productId = id.parse(req.params.productId);
    const { role } = req.businessAccess!;
    checkCost(role, data);
    const variant = await withConflicts(() => prisma.$transaction(async tx => {
      const product = await tx.product.findUniqueOrThrow({
        where: { id: productId, ...scope(req, true), active: true },
        select: { business: { select: { businessType: true } } },
      });
      if (product.business.businessType === "RETAIL") throw new AppError("Retail products already have a default variant", 409);
      const variantId = await addVariant(tx, req, productId, data);
      await recordAudit(tx, req, { businessId: req.businessAccess!.id, action: "variant.create", entityType: "ProductVariant", entityId: variantId });
      return tx.productVariant.findUniqueOrThrow({
        where: { id: variantId, product: scope(req, true) }, select: variantSelect(role),
      });
    }));
    reply(res, withAverageCost(variant), 201);
  });

  router.patch(prefix + "/products/:productId/variants/:variantId", ...write, async (req, res) => {
    const data = variantUpdate.parse(req.body);
    const { role, id: businessId } = req.businessAccess!;
    checkCost(role, data);
    const where = {
      id: id.parse(req.params.variantId), productId: id.parse(req.params.productId), businessId,
      product: { ...scope(req, true), active: true },
    };
    const variant = await withConflicts(() => prisma.$transaction(async tx => {
      const existing = await tx.productVariant.findUniqueOrThrow({
        where, select: { size: true, color: true, product: { select: { business: { select: { businessType: true } } } } },
      });
      checkRetailVariant(existing.product.business.businessType, [data]);
      const changesCombination = data.size !== undefined || data.color !== undefined;
      const updated = await tx.productVariant.update({
        where,
        data: {
          ...data,
          skuKey: data.sku === undefined ? undefined : normalize(data.sku),
          combinationKey: changesCombination
            ? combinationKey(data.size === undefined ? existing.size : data.size, data.color === undefined ? existing.color : data.color)
            : undefined,
        },
        select: variantSelect(role),
      });
      await recordAudit(tx, req, { businessId, action: "variant.update", entityType: "ProductVariant", entityId: updated.id });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    reply(res, withAverageCost(variant));
  });

  router.get(prefix + "/inventory", ...read, async (req, res) => {
    const query = inventoryQuery.parse(req.query);
    const term = query.q ? includes(query.q) : undefined;
    const businessId = req.businessAccess!.id;
    const threshold = prisma.productVariant.fields.lowStockThreshold;
    const where: Prisma.ProductVariantWhereInput = {
      businessId,
      product: { ...scope(req, true), active: activeFilter(query.active), categoryId: query.categoryId },
      currentStock: query.lowStock === undefined ? undefined : query.lowStock === "true" ? { lte: threshold } : { gt: threshold },
      OR: term ? [{ sku: term }, { barcode: term }, { product: { name: term } }] : undefined,
    };
    const [items, total] = await prisma.$transaction([
      prisma.productVariant.findMany({
        where, ...pageArgs(query), orderBy: [{ sku: "asc" }, { id: "asc" }],
        select: {
          ...variantSelect(req.businessAccess!.role),
          product: { select: { id: true, name: true, unit: true, categoryId: true, active: true, hsnCode: true, gstRate: true } },
        },
      }),
      prisma.productVariant.count({ where }),
    ]);
    pageReply(res, items.map(withAverageCost), total, query);
  });

  router.get(prefix + "/inventory/summary", ...read, async (req, res) => {
    const product = { ...scope(req), active: true };
    const where = { businessId: req.businessAccess!.id, product };
    const [productCount, stock, lowStockCount] = await prisma.$transaction([
      prisma.product.count({ where: product }),
      prisma.productVariant.aggregate({ where, _count: true, _sum: { currentStock: true } }),
      prisma.productVariant.count({ where: { ...where, currentStock: { lte: prisma.productVariant.fields.lowStockThreshold } } }),
    ]);
    reply(res, {
      productCount, variantCount: stock._count, totalStock: stock._sum.currentStock?.toString() ?? "0", lowStockCount,
    });
  });

  router.get(prefix + "/inventory/movements", ...read, async (req, res) => {
    const query = movementQuery.parse(req.query);
    const where = {
      businessId: req.businessAccess!.id, variantId: query.variantId, type: query.type,
      variant: { product: scope(req) },
    };
    const [items, total] = await prisma.$transaction([
      prisma.stockMovement.findMany({ where, select: movementSelect, orderBy: { position: "desc" }, ...pageArgs(query) }),
      prisma.stockMovement.count({ where }),
    ]);
    pageReply(res, items, total, query);
  });

  router.post(prefix + "/inventory/movements", ...write, async (req, res) => {
    const { variantId, type, quantity, reason, unitCost } = movementInput.parse(req.body);
    const { id: businessId, userId: actorId, role } = req.businessAccess!;
    if (unitCost !== undefined && !businessPermissions.editInventoryCost.includes(role))
      throw new AppError("Permission denied for inventory cost", 403);
    const amount = new Prisma.Decimal(quantity);
    const { stockMovement } = await withConflicts(() => prisma.$transaction(async tx => {
      const result = await recordStockMovement(tx, {
        businessId, variantId, actorId, type, reason, delta: type === "STOCK_OUT" ? amount.negated() : amount,
        incomingCost: unitCost === undefined ? undefined : receiptValue(amount, unitCost),
        requiresCostPermission: unitCost !== undefined,
      });
      await recordAudit(tx, req, { businessId, action: "inventory.adjust", entityType: "StockMovement", entityId: result.stockMovement.id });
      return result;
    }));
    reply(res, stockMovement, 201);
  });

  return router;
}
