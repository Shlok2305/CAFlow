import type { BusinessSummary } from "../BusinessProvider";
import type { ContactKind } from "./Contacts";
import type { GstSnapshot } from "../compliance/gst";

export type DocumentKind = "purchases" | "sales";
export type DocumentStatus = "DRAFT" | "POSTED" | "CANCELLED";
export type DocumentItem = {
  id: string; variantId: string; productName: string; sku: string; size?: string | null;
  color?: string | null; unit: string; quantity: string; unitPrice: string;
  discount: string; taxRate: string | null; taxName: string | null; tax: string;
  subtotal: string; total: string;
  hsnCode?: string | null; gstRate?: string | null; gstTaxableValue?: string | null;
  cgstAmount?: string | null; sgstAmount?: string | null; utgstAmount?: string | null; igstAmount?: string | null;
};
export type TradeDocument = {
  id: string; number: string; date: string; status: DocumentStatus; notes: string | null;
  partyName: string | null; supplierId?: string; customerId?: string | null;
  subtotal: string; discount: string; tax: string; total: string; items: DocumentItem[];
  postedAt: string | null; cancelledAt: string | null;
  gstSnapshot?: GstSnapshot | null;
};

export const documentTitle = {
  purchases: { singular: "purchase", plural: "Purchases", party: "Supplier", contactKind: "suppliers" },
  sales: { singular: "sale", plural: "Sales", party: "Customer", contactKind: "customers" },
} satisfies Record<DocumentKind, { singular: string; plural: string; party: string; contactKind: ContactKind }>;
export const statuses: { value: DocumentStatus; label: string }[] = [
  { value: "DRAFT", label: "Draft" }, { value: "POSTED", label: "Posted" }, { value: "CANCELLED", label: "Cancelled" },
];

export function canReadTrade(business: BusinessSummary, kind: "suppliers" | DocumentKind) {
  return kind === "sales" || business.role !== "EMPLOYEE";
}
export function canWriteDocument(business: BusinessSummary, kind: DocumentKind) {
  return business.role !== "ACCOUNTANT" && canReadTrade(business, kind);
}
export function documentDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
}
export function localDate() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, "0")).join("-");
}

function fixed(value: string, scale: number) {
  if (!/^\d{1,20}(?:\.\d{1,8})?$/.test(value)) return BigInt(0);
  const [integer, fraction = ""] = value.split(".");
  return BigInt(integer + fraction.padEnd(scale, "0").slice(0, scale));
}
const rounded = (value: bigint, divisor: bigint) => (value + divisor / BigInt(2)) / divisor;

// Preview mirrors the server's per-line paise rounding. The API recalculates on save.
export function previewLine(quantity: string, unitPrice: string, discount: string, taxRate: string, splitTax = false) {
  const gross = rounded(fixed(quantity, 3) * fixed(unitPrice, 2), BigInt(1000));
  const discounted = fixed(discount, 2);
  const net = gross > discounted ? gross - discounted : BigInt(0);
  const tax = splitTax
    ? rounded(net * fixed(taxRate, 4), BigInt(2_000_000)) * BigInt(2)
    : rounded(net * fixed(taxRate, 4), BigInt(1_000_000));
  return { gross, discount: discounted, tax, total: net + tax };
}

export function previewMoney(paise: bigint) {
  const rupees = new Intl.NumberFormat("en-IN").format(paise / BigInt(100));
  return `₹${rupees}.${String(paise % BigInt(100)).padStart(2, "0")}`;
}

export const documentMoney = (value: string) => previewMoney(fixed(value, 2));
