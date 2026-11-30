import { z } from "zod";
import { gstDocumentInput, gstRate, hsnCode } from "./gst.validation.js";

export const recordId = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => text(max).nullable().optional();
const partyFields = {
  name: text(150),
  phone: optionalText(30),
  email: z.string().trim().max(254).pipe(z.email()).nullable().optional(),
  address: optionalText(500),
  gstNumber: z.string().trim().toUpperCase().regex(
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/,
    "Enter a GST number in the standard 15-character format",
  ).nullable().optional(),
  notes: optionalText(2000),
};
const nonempty = (value: object) => Object.keys(value).length > 0;
export const contactInput = z.strictObject(partyFields);
export const contactPatch = contactInput.partial().refine(nonempty, "Provide at least one contact field");

const pagination = {
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};
export const contactQuery = z.strictObject({
  ...pagination,
  active: z.enum(["true", "false", "all"]).default("true"),
});
export const documentQuery = z.strictObject({
  ...pagination,
  status: z.enum(["DRAFT", "POSTED", "CANCELLED"]).optional(),
});

const decimal = z.union([z.string().trim(), z.number()]).transform(String);
const money = decimal.pipe(z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/, "Use a nonnegative amount with up to two decimal places"));
const quantity = decimal.pipe(z.string().regex(/^\d{1,11}(?:\.\d{1,3})?$/, "Use a positive quantity with up to three decimal places"))
  .refine(value => Number(value) > 0, "Quantity must be positive");
const percent = decimal.pipe(z.string().regex(/^\d{1,3}(?:\.\d{1,4})?$/, "Use a tax percentage with up to four decimal places"))
  .refine(value => Number(value) <= 100, "Tax rate must be between 0 and 100");
const date = z.iso.date().refine(value => !value.startsWith("0000-"), "Enter a valid transaction date");
const number = text(80).pipe(z.string().regex(/^[a-z0-9][a-z0-9 ./_-]*$/i,
  "Use letters, numbers, spaces, periods, slashes, underscores or hyphens")).transform(value => value.toUpperCase()).optional();
const item = z.strictObject({
  variantId: recordId,
  quantity,
  unitPrice: money,
  discount: money.optional(),
  taxRate: percent.optional(),
  taxName: optionalText(80),
  hsnCode: hsnCode.nullable().optional(),
  gstRate: gstRate.nullable().optional(),
});
const docFields = {
  number,
  date,
  notes: optionalText(2000),
  items: z.array(item).min(1).max(100),
  gst: gstDocumentInput.nullable().optional(),
};
export const purchaseInput = z.strictObject({ ...docFields, supplierId: recordId });
export const saleInput = z.strictObject({ ...docFields, customerId: recordId.nullable().optional() });
export const purchasePatch = purchaseInput.partial().refine(nonempty, "Provide at least one document field");
export const salePatch = saleInput.partial().refine(nonempty, "Provide at least one document field");
export const documentAction = z.strictObject({}).optional();
