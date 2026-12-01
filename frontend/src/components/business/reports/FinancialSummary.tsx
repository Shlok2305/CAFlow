"use client";

import Link from "next/link";
import { useState } from "react";
import { base, query, ResourceNotice, useResource } from "../catalogue/client";
import { getPreset, reportMoney, type FinancialReport } from "./reportData";

type DashboardFigures = Pick<FinancialReport, "netRevenue" | "grossProfit" | "inventoryValue">;

export function FinancialSummary({ businessId }: { businessId: string }) {
  const [range] = useState(() => getPreset("month"));
  const params = query(range);
  const resource = useResource<DashboardFigures>(`${base(businessId)}/reports/dashboard?${params}`);
  const data = resource.response?.data;
  return <section className="catalogue-panel">
    <div className="catalogue-subheading">
      <h2>Financial overview</h2>
      <Link className="secondary" href="/reports">View reports</Link>
    </div>
    <ResourceNotice {...resource} />
    {data && <dl className="catalogue-metrics trade-metrics financial-metrics">
      {([
        ["Net sales this month", data.netRevenue],
        ["Gross profit this month", data.grossProfit],
        ["Current inventory valuation", data.inventoryValue],
      ] as const).map(([label, amount]) => <div className="business-card" key={label}>
        <dt>{label}</dt><dd><strong>{reportMoney(amount)}</strong></dd>
      </div>)}
    </dl>}
  </section>;
}
