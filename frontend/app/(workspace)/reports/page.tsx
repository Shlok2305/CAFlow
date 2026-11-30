"use client";

import { useState, type FormEvent } from "react";
import { base, query, ResourceNotice, SectionHeading, Tenant, useResource } from "@/components/business/catalogue/client";
import { documentDate, documentMoney } from "@/components/business/transactions/document";

const activity = [
  ["sales", "Posted sales"], ["purchases", "Posted purchases"], ["expenses", "Expenses"],
] as const;
const cash = [
  ["customerPayments", "Customer payments received"], ["supplierPayments", "Supplier payments made"],
] as const;
const balances = [
  ["receivables", "Outstanding receivables"], ["payables", "Outstanding payables"],
] as const;
type Summary = Record<(typeof activity | typeof cash | typeof balances)[number][0], string>;

function FinancialOverview({ businessId }: { businessId: string }) {
  const [range, setRange] = useState({ from: "", to: "" });
  const [error, setError] = useState("");
  const resource = useResource<Summary>(`${base(businessId)}/reports/summary?${query(range)}`);
  const data = resource.response?.data;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const from = String(fields.get("from") ?? "");
    const to = String(fields.get("to") ?? "");
    if (from && to && from > to) return setError("End date must be on or after start date.");
    setError("");
    setRange({ from, to });
  }

  const sections = [
    { title: "Transaction totals", hint: "By document or expense date in the selected range.", rows: activity },
    { title: "Cash flow from payments", hint: "By payment date in the selected range.", rows: cash },
    {
      title: "Outstanding balances",
      hint: range.to ? `Through ${documentDate(range.to)}, including balances carried forward.` : "Across all recorded dates, including balances carried forward.",
      rows: balances,
    },
  ];

  return <>
    <SectionHeading title="Financial overview" description="Review business activity, payments and open balances." />
    <form className="business-card catalogue-panel" onSubmit={apply} onReset={() => {
      setError(""); setRange({ from: "", to: "" });
    }}>
      <div className="catalogue-filters">
        <label>From<input name="from" type="date" /></label>
        <label>To<input name="to" type="date" /></label>
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="business-actions">
        <button className="primary">Apply dates</button>
        <button className="secondary" type="reset">Clear dates</button>
      </div>
    </form>
    <ResourceNotice {...resource} />
    {data && sections.map(section => <section key={section.title} className="business-card catalogue-panel">
      <div className="catalogue-subheading"><h2>{section.title}</h2></div>
      <p className="business-lede">{section.hint}</p>
      <dl className="trade-totals">
        {section.rows.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{documentMoney(data[key])}</dd></div>)}
      </dl>
    </section>)}
  </>;
}

export default function Page() {
  return <Tenant>{business => business.role === "EMPLOYEE"
    ? <p className="notice error" role="alert">Your role cannot access reports.</p>
    : <FinancialOverview businessId={business.id} />}</Tenant>;
}
