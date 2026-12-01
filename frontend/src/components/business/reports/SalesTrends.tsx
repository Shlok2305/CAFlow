"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { documentDate } from "../transactions/document";
import { reportMoney, type FinancialReport, type ReportPeriod } from "./reportData";

const axis = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const month = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

function periodLabel(value: string, grouping: "daily" | "monthly") {
  return grouping === "monthly" ? month.format(new Date(value.length === 7 ? value + "-01" : value)) : documentDate(value);
}

function TrendTable({ rows, grouping }: { rows: ReportPeriod[]; grouping: "daily" | "monthly" }) {
  return <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table">
    <table className="catalogue-table">
      <thead><tr><th scope="col">Period</th><th scope="col">Net sales</th><th scope="col">Posted purchases</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.period}>
        <th scope="row">{periodLabel(row.period, grouping)}</th>
        <td>{reportMoney(row.sales)}</td><td>{reportMoney(row.purchases)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function SalesTrends({ trends }: { trends: FinancialReport["trends"] }) {
  const [grouping, setGrouping] = useState<"daily" | "monthly">("daily");
  const rows = trends[grouping];
  const points = rows.map(row => ({
    label: periodLabel(row.period, grouping),
    sales: Number(row.sales),
    purchases: Number(row.purchases),
    exact: row,
  }));
  return <section className="business-card catalogue-panel">
    <div className="catalogue-subheading">
      <h2>Sales and purchase trends</h2>
      <div className="business-actions report-controls" aria-label="Trend grouping" role="group">
        {(["daily", "monthly"] as const).map(period => <button className="shell-button" type="button"
          key={period} aria-pressed={grouping === period} onClick={() => setGrouping(period)}>
          {period === "daily" ? "Daily" : "Monthly"}
        </button>)}
      </div>
    </div>
    <p className="business-lede">By document date. Net sales exclude tax. Posted purchases include tax.</p>
    {points.length === 0 ? <p className="catalogue-empty">No posted sales or purchases in this period.</p> : <>
      <div className="financial-chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis dataKey="label" minTickGap={24} tick={{ fontSize: 12, fill: "var(--text-muted)" }} />
            <YAxis width={64} tickFormatter={value => "₹" + axis.format(value)} tick={{ fontSize: 12, fill: "var(--text-muted)" }} />
            <Tooltip contentStyle={{ background: "var(--surface-raised)", border: "1px solid var(--line)", borderRadius: 10, color: "var(--text)" }} formatter={(value, name, item) => {
              const exact = (item.payload as (typeof points)[number] | undefined)?.exact;
              return [reportMoney(exact?.[name === "Net sales" ? "sales" : "purchases"] ?? String(value)), name];
            }} />
            <Legend />
            <Bar dataKey="sales" name="Net sales" fill="var(--brand)" isAnimationActive={false} />
            <Bar dataKey="purchases" name="Posted purchases" fill="var(--secondary)" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="trade-data report-controls">
        <summary>View trend data</summary>
        <TrendTable rows={rows} grouping={grouping} />
      </details>
      <div className="report-print-only"><TrendTable rows={rows} grouping={grouping} /></div>
    </>}
  </section>;
}
