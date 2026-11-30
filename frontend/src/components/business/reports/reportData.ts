import { documentMoney } from "../transactions/document";

export type DateRange = { from: string; to: string };
export type ReportPeriod = { period: string; sales: string; purchases: string };
export type FinancialReport = {
  sales: string;
  purchases: string;
  expenses: string;
  customerPayments: string;
  supplierPayments: string;
  receivables: string;
  payables: string;
  netRevenue: string;
  cogs: string | null;
  grossProfit: string | null;
  grossMargin: string | null;
  operatingProfit: string | null;
  netCashMovement: string;
  inventoryValue: string | null;
  incompleteSaleCount: number;
  uncostedVariantCount: number;
  topProducts: { name: string; quantity: string; revenue: string }[];
  lowStock: { name: string; sku: string; quantity: string; threshold: string }[];
  trends: { daily: ReportPeriod[]; monthly: ReportPeriod[] };
};

export const presets = [
  ["today", "Today"], ["week", "Last 7 days"], ["month", "This month"], ["previous", "Last month"],
] as const;
export type Preset = typeof presets[number][0];

const localCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

export function getPreset(preset: Preset, now = new Date()): DateRange {
  const parts = localCalendar.formatToParts(now);
  const part = (name: string) => Number(parts.find(entry => entry.type === name)?.value);
  const year = part("year");
  const month = part("month") - 1;
  const day = part("day");
  const date = (monthOffset: number, value: number) => isoDate(new Date(Date.UTC(year, month + monthOffset, value)));
  const today = date(0, day);
  switch (preset) {
    case "today": return { from: today, to: today };
    case "week": return { from: date(0, day - 6), to: today };
    case "month": return { from: date(0, 1), to: today };
    case "previous": return { from: date(-1, 1), to: date(0, 0) };
  }
}

export function reportMoney(value: string | null) {
  if (value === null) return "Unavailable";
  return value.startsWith("-") ? "-" + documentMoney(value.slice(1)) : documentMoney(value);
}

export const reportRows = [
  ["Posted sales, including tax", "sales"], ["Posted purchases, including tax", "purchases"],
  ["Net sales revenue", "netRevenue"], ["Cost of goods sold", "cogs"], ["Gross profit", "grossProfit"],
  ["Gross margin (%)", "grossMargin"], ["Operating expenses", "expenses"],
  ["Estimated operating profit", "operatingProfit"], ["Customer payments received", "customerPayments"],
  ["Supplier payments made", "supplierPayments"], ["Recorded net cash movement", "netCashMovement"],
  ["Outstanding receivables", "receivables"], ["Outstanding payables", "payables"],
  ["Current inventory valuation", "inventoryValue"], ["Sales with incomplete costs", "incompleteSaleCount"],
  ["Stocked variants with incomplete costs", "uncostedVariantCount"],
] as const;

export function csvCell(value: string, numeric = false) {
  if (numeric && /^-?\d+(?:\.\d+)?$/.test(value)) return value;
  // Quote every text field and neutralize spreadsheet formulas, including
  // control characters and normalized variants of the trigger characters.
  const normalized = Array.from(value.normalize("NFKC"))
    .find(character => character.trim() && character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127);
  const danger = /^[\t\r\n]/.test(value) || (normalized !== undefined && "=+@-".includes(normalized));
  return '"' + (danger ? "'" : "") + value.replaceAll('"', '""') + '"';
}

export function exportReport(report: FinancialReport, range: DateRange) {
  const rows = [
    ["Section", "Metric", "Identifier", "Value", "Detail"],
    ["Date range", "From", "", range.from || "All dates", ""],
    ["Date range", "Through", "", range.to || "All dates", ""],
    ...reportRows.map(([label, key]) => ["Summary", label, "", String(report[key] ?? "Unavailable"), ""]),
    ...report.topProducts.map(row => ["Top products", row.name, "", row.revenue, row.quantity]),
    ...report.lowStock.map(row => ["Low stock", row.name, row.sku, row.quantity, row.threshold]),
    ...(["daily", "monthly"] as const).flatMap(group => report.trends[group]
      .map(row => [`Trends (${group})`, "Sales and purchases", row.period, row.sales, row.purchases])),
  ];
  const csv = rows.map(row => row.map((value, index) => csvCell(value, index >= 3)).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "caflow-financial-report.csv";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
