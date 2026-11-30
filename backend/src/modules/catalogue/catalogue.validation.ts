import { z } from "zod";
import { gstRate, hsnCode } from "../commerce/gst.validation.js";

export const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => text(max).nullable().optional();
const inputDecimal = z.union([z.string().trim(), z.number()]).transform(String);
const money = inputDecimal.pipe(z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/, "Use a nonnegative amount with up to two decimal places"));
const stock = inputDecimal.pipe(z.string().regex(/^\d{1,11}(?:\.\d{1,3})?$/, "Use a nonnegative quantity with up to three decimal places"));
const signedStock = inputDecimal.pipe(z.string().regex(/^-?\d{1,11}(?:\.\d{1,3})?$/, "Use a quantity with up to three decimal places"));

export const categoryInput = z.strictObject({ name: text(100) });
const productFields = {
  name: text(150),
  description: optional(2000),
  categoryId: id.nullable().optional(),
  unit: text(30),
  hsnCode: hsnCode.nullable().optional(),
  gstRate: gstRate.nullable().optional(),
};
const variantFields = {
  sku: text(80),
  size: optional(50),
  color: optional(50),
  barcode: optional(64),
  purchaseCost: money.optional(),
  sellingPrice: money,
  lowStockThreshold: stock.optional(),
};
export const variantCreate = z.strictObject({ ...variantFields, openingStock: stock.optional() });
const nonempty = (value: object) => Object.keys(value).length > 0;
export const variantUpdate = z.strictObject(variantFields).partial().refine(nonempty, "Provide at least one variant field");
export const productCreate = z.strictObject({ ...productFields, variants: z.array(variantCreate).min(1).max(50) });
export const productUpdate = z.strictObject(productFields).partial().refine(nonempty, "Provide at least one product field");

const pages = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};
const search = {
  q: z.string().trim().max(100).optional(),
  active: z.enum(["true", "false", "all"]).default("true"),
};
export const categoryQuery = z.strictObject({ ...pages, ...search });
export const productQuery = z.strictObject({ ...pages, ...search, categoryId: id.optional() });
export const inventoryQuery = productQuery.extend({ lowStock: z.enum(["true", "false"]).optional() });

const manualType = z.enum(["STOCK_IN", "STOCK_OUT", "ADJUSTMENT"]);
const movementTypes = z.enum(["OPENING", "STOCK_IN", "STOCK_OUT", "ADJUSTMENT", "PURCHASE", "SALE", "PURCHASE_RETURN", "SALE_RETURN"]);
export const movementInput = z.strictObject({
  variantId: id,
  type: manualType,
  quantity: signedStock,
  reason: text(500),
  unitCost: money.optional(),
}).refine(value => Number(value.quantity) !== 0 && (value.type === "ADJUSTMENT" || Number(value.quantity) > 0), {
  path: ["quantity"], message: "Use a positive quantity for stock in or out, or a nonzero signed adjustment",
}).refine(value => value.unitCost === undefined || (value.type !== "STOCK_OUT" && Number(value.quantity) > 0), {
  path: ["unitCost"], message: "Unit cost is only accepted when adding stock",
});
export const movementQuery = z.strictObject({
  ...pages,
  variantId: id.optional(),
  type: movementTypes.optional(),
});
