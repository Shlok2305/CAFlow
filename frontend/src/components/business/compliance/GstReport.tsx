"use client";
import Select from "@/components/ui/Select";

import Link from "next/link";
import api from "@/lib/api";
import { Badge } from "@/components/ui";
import { useState, type FormEvent } from "react";
import { base, query, ResourceNotice, SectionHeading, useResource } from "../catalogue/client";
import { csvCell, getPreset, reportMoney } from "../reports/reportData";
import { documentDate } from "../transactions/document";
import type { BusinessSummary } from "../BusinessProvider";
import { ComplianceTasks } from "./ComplianceTasks";
import { stateName, type GstProfile, type TaxParts } from "./gst";

type RegisterRow = {
  id: string; number: string; date: string; status: "POSTED" | "CANCELLED";
  partyName: string | null; total: string; recordedTax: string;
  completeness: "COMPLETE" | "INCOMPLETE";
  supplierGstin: string | null; recipientGstin: string | null; placeOfSupplyStateCode: string | null;
  transactionType: "B2B" | "B2C" | null; tax: TaxParts | null; reviewReasons: string[];
};
type Hsn = TaxParts & { hsnCode: string; gstRate: string; transactionType: "B2B" | "B2C" };
type Report = {
  period: { from: string; to: string; taxPeriod: string | null };
  sales: RegisterRow[];
  purchases: RegisterRow[];
  summary: {
    sales: TaxParts; purchases: TaxParts; b2b: TaxParts; b2c: TaxParts;
    outputTax: string; recordedPurchaseTax: string; potentialInputTaxCredit: string | null;
    verifiedInputTaxCredit: null; indicativeTaxLiability: string | null;
    incompleteSales: number; incompletePurchases: number; cancelledSales: number; cancelledPurchases: number;
    reviewSales: number; reviewPurchases: number;
  };
  hsn: Hsn[]; purchaseHsn: Hsn[];
  gstr1: { b2b: TaxParts; b2c: TaxParts; hsn: Hsn[] };
  gstr3b: {
    outward: TaxParts; recordedInward: TaxParts; potentialInputTaxCredit: string | null;
    indicativeTaxLiability: string | null;
  };
  warnings: string[];
};
const taxFields = ["taxableValue", "cgst", "sgst", "utgst", "igst"] as const;
const taxLabels = ["Taxable value", "CGST", "SGST", "UTGST", "IGST"];
const guides = [
  ["GST Portal", "https://www.gst.gov.in/"],
  ["CBIC GST", "https://cbic-gst.gov.in/"],
  ["GSTR-1 preparation", "https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm"],
  ["GSTR-3B preparation", "https://tutorial.gst.gov.in/userguide/returns/Create_and_Submit_GSTR3B.htm"],
  ["GSTR-2B and ITC reconciliation", "https://tutorial.gst.gov.in/userguide/returns/Manual_gstr2b.htm"],
];

function exportRegister(rows: RegisterRow[], kind: "sales" | "purchases", period: Report["period"]) {
  downloadCsv(kind, period, [
    ["Document number", "Date", "Status", "GST record", "Party", "Supplier GSTIN", "Recipient GSTIN", "Supply state",
      "Transaction type", "Document total", "Recorded tax", ...taxLabels, "Review notes"],
    ...rows.map(row => [
      row.number, row.date, row.status, row.completeness, row.partyName ?? "", row.supplierGstin ?? "",
      row.recipientGstin ?? "", row.placeOfSupplyStateCode ?? "", row.transactionType ?? "", row.total, row.recordedTax,
      ...taxFields.map(field => row.tax?.[field] ?? ""), row.reviewReasons.join("; "),
    ]),
  ], index => index >= 9 && index <= 15);
}

function exportSummary(report: Report) {
  const values = (section: string, label: string, totals: TaxParts) =>
    [section, label, ...taxFields.map(field => totals[field]), ""];
  downloadCsv("summary", report.period, [
    ["Section", "Supplies or metric", ...taxLabels, "Amount"],
    values("GSTR-1 preparation", "B2B", report.gstr1.b2b),
    values("GSTR-1 preparation", "B2C", report.gstr1.b2c),
    values("GSTR-3B preparation", "Outward", report.gstr3b.outward),
    values("GSTR-3B preparation", "Recorded inward", report.gstr3b.recordedInward),
    ["GSTR-3B preparation", "Recorded purchase tax", "", "", "", "", "", report.summary.recordedPurchaseTax],
    ["GSTR-3B preparation", "Potential ITC for review", "", "", "", "", "", report.gstr3b.potentialInputTaxCredit ?? "Unavailable"],
    ["GSTR-3B preparation", "Indicative liability before ITC", "", "", "", "", "", report.gstr3b.indicativeTaxLiability ?? "Unavailable"],
    ...report.gstr1.hsn.map(row => values("Outward HSN", hsnLabel(row), row)),
    ...report.purchaseHsn.map(row => values("Inward HSN", hsnLabel(row), row)),
    ...report.warnings.map(warning => ["Review warning", warning]),
  ], index => index >= 2);
}

function downloadCsv(name: string, period: Report["period"], rows: string[][], numeric: (index: number) => boolean) {
  const csv = rows.map(row => row.map((value, index) => csvCell(value, numeric(index))).join(",")).join("\r\n");
  const href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = href; link.download = `caflow-gst-${name}-${period.from}-${period.to}.csv`;
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function TaxFigures({ rows }: { rows: [string, TaxParts][] }) {
  return <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
    <thead><tr><th scope="col">Supplies</th>{taxLabels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{rows.map(([name, values]) => <tr key={name}><th scope="row">{name}</th>
      {taxFields.map(field => <td key={field}>{reportMoney(values[field])}</td>)}</tr>)}</tbody>
  </table></div>;
}

function Register({ rows, kind, period, businessId }: { rows: RegisterRow[]; kind: "sales" | "purchases"; period: Report["period"]; businessId: string }) {
  return <section className="business-card catalogue-panel">
    <div className="catalogue-subheading"><h2>{kind === "sales" ? "Sales tax register" : "Purchase tax register"}</h2>
      <button className="secondary" disabled={!rows.length} onClick={() => exportRegister(rows, kind, period)}>Export CSV</button>
      <a className="secondary" href={`${api.defaults.baseURL}${base(businessId)}/compliance/register.csv?${query({ kind, from: period.from, to: period.to })}`}>Download full CSV</a>
    </div>
    {!rows.length ? <p className="catalogue-empty">No posted or cancelled documents in this period.</p>
      : <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>Document</th><th>Party and place of supply</th><th>Status</th><th>Recorded tax</th>
          {taxLabels.map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <th scope="row"><Link className="text-link" href={`/${kind}/${row.id}`}>{row.number}</Link><small>{documentDate(row.date)}</small></th>
          <td>{row.partyName ?? "Walk-in customer"}<small>{stateName(row.placeOfSupplyStateCode)}{row.transactionType ? ` · ${row.transactionType}` : ""}</small>
            {row.supplierGstin && <small>Supplier GSTIN {row.supplierGstin}</small>}
            {row.recipientGstin && <small>Recipient GSTIN {row.recipientGstin}</small>}</td>
          <td><Badge tone={row.status === "CANCELLED" ? "error" : "success"}>{row.status === "CANCELLED" ? "Cancelled" : "Posted"}</Badge>
            {row.completeness === "INCOMPLETE" && <small className="catalogue-warning">GST details incomplete</small>}
            {!!row.reviewReasons.length && <small>{row.reviewReasons.join(" · ")}</small>}</td>
          <td>{reportMoney(row.recordedTax)}</td>
          {taxFields.map(field => <td key={field}>{row.tax ? reportMoney(row.tax[field]) : "—"}</td>)}
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

const hsnLabel = (row: Hsn) => `${row.hsnCode} · ${row.gstRate}% · ${row.transactionType}`;

function HsnSummary({ rows, title }: { rows: Hsn[]; title: string }) {
  return <section className="business-card catalogue-panel">
    <div className="catalogue-subheading"><h2>{title}</h2></div>
    {rows.length ? <TaxFigures rows={rows.map(row => [hsnLabel(row), row])} />
      : <p className="catalogue-empty">No complete HSN records in this period.</p>}
  </section>;
}

export function GstReport({ business }: { business: BusinessSummary }) {
  const [filters, setFilters] = useState<Record<string, string>>(() => getPreset("month"));
  const [mode, setMode] = useState("range");
  const [error, setError] = useState("");
  const resource = useResource<Report>(`${base(business.id)}/compliance/report?${query(filters)}`);
  const profile = useResource<GstProfile>(base(business.id)).response?.data;
  const report = resource.response?.data;
  const regular = profile?.gstRegistrationStatus === "REGISTERED" && profile.gstScheme === "REGULAR";

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const from = String(fields.get("from") ?? "");
    const to = String(fields.get("to") ?? "");
    if (mode === "range" && from > to) { setError("End date must be on or after start date."); return; }
    setError("");
    setFilters(mode === "period" ? { taxPeriod: String(fields.get("taxPeriod") ?? "") } : { from, to });
  }

  return <>
    <SectionHeading title="GST and Compliance" description="Review recorded GST and prepare information for an accountant." />
    <section className="business-card catalogue-panel">
      <div className="catalogue-subheading"><h2>GST overview</h2>
        <div className="business-actions">
          {report && <button className="secondary" onClick={() => exportSummary(report)}>Export summary CSV</button>}
          <Link className="secondary" href="/settings">GST settings</Link>
        </div>
      </div>
      {profile && <p className="business-lede">{regular
        ? `Regular registration · ${profile.gstNumber} · ${stateName(profile.gstStateCode)}`
        : profile.gstRegistrationStatus === "UNREGISTERED" ? "Unregistered business. Regular GST calculation is unavailable."
          : profile.gstScheme ? "This registration scheme needs accountant review. Regular GST calculation is unavailable."
            : "Add the GST profile in settings before recording structured GST."}</p>}
      <form onSubmit={apply}>
        <div className="catalogue-filters">
          <label>Filter by<Select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="range">Date range</option><option value="period">Tax period</option>
          </Select></label>
          {mode === "range" ? <>
            <label>From<input name="from" type="date" required defaultValue={filters.from ?? getPreset("month").from} /></label>
            <label>To<input name="to" type="date" required defaultValue={filters.to ?? getPreset("month").to} /></label>
          </> : <label>Tax period<input name="taxPeriod" required placeholder="YYYY-MM or YYYY-QN" defaultValue={filters.taxPeriod}
            pattern="[0-9]{4}-(0[1-9]|1[0-2]|Q[1-4])" /></label>}
        </div>
        {mode === "period" && <p className="hint">For a calendar quarter, use YYYY-Q1 for January through March.</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <div><button className="primary">Apply period</button></div>
      </form>
      <ResourceNotice {...resource} />
      {report && <>
        <p className="business-lede">{documentDate(report.period.from)} to {documentDate(report.period.to)}.</p>
        <TaxFigures rows={[["Sales", report.summary.sales], ["Purchases", report.summary.purchases]]} />
        <p className="hint">Sales requiring review {report.summary.reviewSales} · Purchases requiring review {report.summary.reviewPurchases} · Cancelled {report.summary.cancelledSales + report.summary.cancelledPurchases}.</p>
      </>}
    </section>
    {report && <>
      {!!report.warnings.length && <ul className="notice financial-warning" aria-label="GST review warnings">
        {report.warnings.map(warning => <li key={warning}>{warning}</li>)}
      </ul>}
      <Register rows={report.sales} kind="sales" period={report.period} businessId={business.id} />
      <Register rows={report.purchases} kind="purchases" period={report.period} businessId={business.id} />
      <section className="business-card catalogue-panel">
        <div className="catalogue-subheading"><h2>GSTR-1 preparation</h2></div>
        <p className="business-lede">Review outward supplies and reconcile the figures before filing through the GST Portal.</p>
        <TaxFigures rows={[["B2B", report.gstr1.b2b], ["B2C", report.gstr1.b2c]]} />
      </section>
      <HsnSummary rows={report.gstr1.hsn} title="Outward HSN summary" />
      <HsnSummary rows={report.purchaseHsn} title="Inward HSN summary" />
      <section className="business-card catalogue-panel">
        <div className="catalogue-subheading"><h2>GSTR-3B preparation</h2></div>
        <p className="business-lede">Recorded purchase tax and potential ITC are separate. Verify eligibility before claiming ITC.</p>
        <TaxFigures rows={[["Outward", report.gstr3b.outward], ["Recorded inward", report.gstr3b.recordedInward]]} />
        <dl className="trade-totals">
          <div><dt>Recorded purchase tax</dt><dd>{reportMoney(report.summary.recordedPurchaseTax)}</dd></div>
          <div><dt>Potential ITC for review</dt><dd>{reportMoney(report.gstr3b.potentialInputTaxCredit)}</dd></div>
          <div><dt>Indicative liability before ITC</dt><dd>{reportMoney(report.gstr3b.indicativeTaxLiability)}</dd></div>
        </dl>
      </section>
    </>}
    <ComplianceTasks business={business} />
    <section className="business-card catalogue-panel">
      <div className="catalogue-subheading"><h2>Official resources</h2></div>
      <ul>{guides.map(([label, url]) => <li key={url}><a className="text-link" href={url} target="_blank" rel="noreferrer">{label}</a></li>)}</ul>
    </section>
  </>;
}
