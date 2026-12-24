"use client";

import Link from "next/link";
import { useBusiness } from "@/components/business/BusinessProvider";
import { InventorySummary } from "@/components/business/catalogue/Inventory";
import { TransactionSummary } from "@/components/business/transactions/Documents";
import { ExpenseTotal } from "@/components/business/expenses/Expenses";
import { BalanceSummary } from "@/components/business/transactions/Payments";
import { FinancialSummary } from "@/components/business/reports/FinancialSummary";
import { Boxes, FilePlus2, PackagePlus } from "lucide-react";

export default function Dashboard() {
  const { active } = useBusiness();
  if (!active) return null;
  const financialAccess = active.role !== "EMPLOYEE";
  return <div className="dashboard-overview" key={active.id}>
    <div className="overview-header">
      <div><h1>Business overview</h1><p className="business-lede">Stock, sales, expenses, payments and outstanding balances.</p></div>
      <div className="overview-header-actions">{active.role !== "ACCOUNTANT" && <Link className="primary" href="/sales/new"><FilePlus2 size={16}/> New sale</Link>}</div>
    </div>
    {financialAccess && <FinancialSummary businessId={active.id} />}
    <div className="overview-workspace-grid">
      <div className="overview-main-column">
        <section className="overview-panel">
          <div className="overview-panel-heading"><div><h2>Inventory at a glance</h2></div><Link href="/inventory" className="overview-panel-link">View inventory</Link></div>
          <InventorySummary business={active} />
          <div className="overview-panel-footer"><span>Current active catalogue</span><Link href="/inventory/low-stock">Review low stock </Link></div>
        </section>
        <section className="overview-panel">
          <div className="overview-panel-heading"><div><h2>Transactions</h2></div><span className="overview-period">All time</span></div>
          <div className="overview-transaction-grid"><TransactionSummary business={active}/>{financialAccess && <ExpenseTotal business={active}/>}</div>
          <p className="overview-footnote">Posted document totals include recorded tax. Cancelled records are excluded.</p>
        </section>
      </div>
      <div className="overview-side-column">
        <section className="overview-panel overview-balances">
          <div className="overview-panel-heading"><div><h2>Payments and balances</h2></div></div>
          <BalanceSummary businessId={active.id} party="customer"/>
          {financialAccess && <BalanceSummary businessId={active.id} party="supplier"/>}
          <p className="overview-footnote">Unsettled amounts, not your bank or cash balance.</p>
        </section>
        <section className="overview-panel overview-shortcuts">
          <div className="overview-panel-heading"><h2>Your next action</h2></div>
          {active.role !== "ACCOUNTANT" && <Link href="/products/new"><PackagePlus size={18}/><span><strong>Add a product</strong><small>Grow your catalogue</small></span></Link>}
          <Link href="/inventory"><Boxes size={18}/><span><strong>Check inventory</strong><small>Quantities and movements</small></span></Link>
        </section>
      </div>
    </div>
  </div>;
}
