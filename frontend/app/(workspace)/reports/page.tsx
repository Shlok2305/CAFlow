"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import api from "@/lib/api";
import { base, query, ResourceNotice, SectionHeading, stock, Tenant, useResource } from "@/components/business/catalogue/client";
import { documentDate } from "@/components/business/transactions/document";
import { exportReport, getPreset, presets, reportMoney, type FinancialReport, type Preset } from "@/components/business/reports/reportData";
const SalesTrends = dynamic(() => import("@/components/business/reports/SalesTrends").then(module => module.SalesTrends), {
  ssr: false,
  loading: () => <section className="business-card catalogue-panel" role="status">Loading sales and purchase trends…</section>,
});

function ReportSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="business-card catalogue-panel">
    <div className="catalogue-subheading"><h2>{title}</h2></div>
    {description && <p className="business-lede">{description}</p>}
    {children}
  </section>;
}

function Figures({ entries }: { entries: [label: string, value: string][] }) {
  return <dl className="trade-totals financial-totals">
    {entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function Performance({ data }: { data: FinancialReport }) {
  return <div className="financial-columns">
    <ReportSection title="Top-selling products" description="Ranked by net sales revenue.">
      {data.topProducts.length === 0 ? <p className="catalogue-empty">No posted product sales in this period.</p>
        : <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
          <thead><tr><th scope="col">Product</th><th scope="col">Quantity sold</th><th scope="col">Net sales</th></tr></thead>
          <tbody>{data.topProducts.map((row, index) => <tr key={index}>
            <th scope="row">{row.name}</th><td>{stock(row.quantity)}</td><td>{reportMoney(row.revenue)}</td>
          </tr>)}</tbody>
        </table></div>}
    </ReportSection>
    <ReportSection title="Low-stock products" description="Current stock and thresholds for active variants.">
      {data.lowStock.length === 0 ? <p className="catalogue-empty">No variants are at or below their threshold.</p>
        : <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
          <thead><tr><th scope="col">Product</th><th scope="col">On hand</th><th scope="col">Threshold</th></tr></thead>
          <tbody>{data.lowStock.map(row => <tr key={row.sku}>
            <th scope="row">{row.name}<small>{row.sku}</small></th>
            <td>{stock(row.quantity)}</td><td>{stock(row.threshold)}</td>
          </tr>)}</tbody>
        </table></div>}
    </ReportSection>
  </div>;
}

function FinancialOverview({ businessId, businessName }: { businessId: string; businessName: string }) {
  const [range, setRange] = useState(() => getPreset("month"));
  const [draft, setDraft] = useState(range);
  const [preset, setPreset] = useState<Preset | "custom">("month");
  const [error, setError] = useState("");
  const resource = useResource<FinancialReport>(`${base(businessId)}/reports/summary?${query(range)}`);
  const data = resource.response?.data;
  const dateLabel = [
    range.from ? `From ${documentDate(range.from)}` : "",
    range.to ? `Through ${documentDate(range.to)}` : "",
  ].filter(Boolean).join(" · ") || "All recorded dates";

  function choose(next: Preset | "custom") {
    setPreset(next);
    setError("");
    if (next === "custom") return;
    const dates = getPreset(next);
    setDraft(dates);
    setRange(dates);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) return setError("End date must be on or after start date.");
    setError("");
    setRange(draft);
  }

  return <div className="financial-report">
    <SectionHeading title="Financial overview" description={`${businessName} · ${dateLabel}`}>
      {data && <div className="business-actions report-controls">
        <button type="button" className="secondary" onClick={() => exportReport(data, range)}>Export CSV</button>
        <a className="secondary" href={`${api.defaults.baseURL}${base(businessId)}/reports/trends.csv?${query(range)}`}>Download daily trends CSV</a>
        <button type="button" className="secondary" onClick={() => window.print()}>Print report</button>
      </div>}
    </SectionHeading>
    <form className="business-card catalogue-panel report-controls" onSubmit={apply}>
      <div className="business-actions" role="group" aria-label="Report dates">
        {presets.map(([value, name]) => <button key={value} type="button" className="shell-button"
          aria-pressed={preset === value} onClick={() => choose(value)}>{name}</button>)}
        <button className="shell-button" type="button" aria-pressed={preset === "custom"} onClick={() => choose("custom")}>
          Custom range
        </button>
      </div>
      {preset === "custom" && <>
        <div className="catalogue-filters">
          <label>From<input name="from" type="date" value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
          <label>To<input name="to" type="date" value={draft.to} onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="business-actions"><button className="primary">Apply dates</button></div>
      </>}
    </form>
    <ResourceNotice {...resource} />
    {data && <>
      <dl className="catalogue-metrics trade-metrics financial-metrics">
        {([
          ["Net sales revenue", data.netRevenue],
          ["Gross profit", data.grossProfit],
          ["Recorded net cash movement", data.netCashMovement],
        ] as const).map(([label, amount]) => <div key={label} className="business-card">
          <dt>{label}</dt><dd><strong>{reportMoney(amount)}</strong></dd>
        </div>)}
      </dl>
      {data.incompleteSaleCount > 0 && <p role="status" className="notice financial-warning">
        Cost snapshots are missing for {data.incompleteSaleCount} {data.incompleteSaleCount === 1 ? "sale" : "sales"} in this period.
        COGS, margin and profit are unavailable for the selected period.
      </p>}
      <div className="financial-columns">
        <ReportSection title="Profit and loss" description="Net sales revenue excludes collected tax.">
          <Figures entries={[
            ["Net sales revenue", reportMoney(data.netRevenue)],
            ["Cost of goods sold", reportMoney(data.cogs)],
            ["Gross profit", reportMoney(data.grossProfit)],
            ["Gross margin", data.grossMargin === null ? "Unavailable" : `${data.grossMargin}%`],
            ["Operating expenses", reportMoney(data.expenses)],
            ["Estimated operating profit", reportMoney(data.operatingProfit)],
          ]} />
        </ReportSection>
        <ReportSection title="Recorded cash movement" description="Based on recorded payments and expenses in this period. Bank and cash balances are outside this report.">
          <Figures entries={[
            ["Customer payments received", reportMoney(data.customerPayments)],
            ["Supplier payments made", reportMoney(data.supplierPayments)],
            ["Expense outflows", reportMoney(data.expenses)],
            ["Recorded net cash movement", reportMoney(data.netCashMovement)],
          ]} />
        </ReportSection>
      </div>
      <SalesTrends trends={data.trends} />
      <div className="financial-columns">
        <ReportSection title="Posted transaction totals" description="Amounts include tax and use document dates.">
          <Figures entries={[["Posted sales", reportMoney(data.sales)], ["Posted purchases", reportMoney(data.purchases)]]} />
        </ReportSection>
        <ReportSection title="Receivables and payables" description={range.to
          ? `Balances through ${documentDate(range.to)} include amounts carried forward.`
          : "Balances include amounts carried forward from all recorded dates."}>
          <Figures entries={[["Outstanding receivables", reportMoney(data.receivables)], ["Outstanding payables", reportMoney(data.payables)]]} />
        </ReportSection>
      </div>
      <ReportSection title="Inventory valuation" description="Current on-hand stock at moving weighted average cost. Includes archived stock and uses live quantities for every date range.">
        {data.uncostedVariantCount > 0 && <p className="notice financial-warning">
          {data.uncostedVariantCount} {data.uncostedVariantCount === 1 ? "stocked variant is" : "stocked variants are"} missing reliable costs.
        </p>}
        <Figures entries={[["Current inventory value", reportMoney(data.inventoryValue)]]} />
      </ReportSection>
      <Performance data={data} />
    </>}
  </div>;
}

export default function Page() {
  return <Tenant>{business => business.role === "EMPLOYEE"
    ? <p className="notice error" role="alert">Your role cannot access reports.</p>
    : <FinancialOverview businessId={business.id} businessName={business.name} />}</Tenant>;
}
