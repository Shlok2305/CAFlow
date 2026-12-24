"use client";

import Link from "next/link";
import { useState } from "react";
import { base, query, ResourceNotice, useResource } from "../catalogue/client";
import { getPreset, reportMoney, type FinancialReport } from "./reportData";

type DashboardFigures = Pick<FinancialReport, "netRevenue" | "grossProfit" | "inventoryValue">;

export function FinancialSummary({ businessId }: { businessId: string }) {
  const [range] = useState(() => getPreset("month"));
  const resource = useResource<DashboardFigures>(`${base(businessId)}/reports/dashboard?${query(range)}`);
  const data = resource.response?.data;
  const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const formatDate = (value: string) => dateFormat.format(new Date(`${value}T00:00:00Z`));
  return <section className="overview-finance" aria-label="Financial overview">
    <div className="overview-finance-heading summary-heading"><div><h2>This month at a glance</h2><p><time dateTime={range.from}>{formatDate(range.from)}</time><span aria-hidden="true"> — </span><time dateTime={range.to}>{formatDate(range.to)}</time></p></div><Link className="secondary" href="/reports">Financial reports</Link></div>
    <ResourceNotice {...resource} />
    {data && <dl className="overview-finance-grid">
      {([
        ["Net sales revenue", data.netRevenue, "Month to date · excluding sales tax"],
        ["Gross profit", data.grossProfit, data.grossProfit === null ? "Incomplete historical costing" : "Month to date · after cost of goods"],
        ["Inventory value", data.inventoryValue, data.inventoryValue === null ? "Incomplete inventory costing" : "Current stock · at recorded cost"],
      ] as const).map(([label, amount, note], index) => <div className={`overview-finance-card${index === 0 ? " overview-featured" : ""}`} key={label}>
        <dt>{label}</dt><dd>{reportMoney(amount)}</dd><p>{note}</p>
      </div>)}
    </dl>}
  </section>;
}
