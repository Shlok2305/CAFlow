"use client";

import Link from "next/link";
import { useBusiness } from "@/components/business/BusinessProvider";
import { InventorySummary } from "@/components/business/catalogue/Inventory";
import { TransactionSummary } from "@/components/business/transactions/Documents";
import { ExpenseTotal } from "@/components/business/expenses/Expenses";
import { BalanceSummary } from "@/components/business/transactions/Payments";
import { FinancialSummary } from "@/components/business/reports/FinancialSummary";
import { ArrowUpRight, Boxes, FilePlus2, PackagePlus } from "lucide-react";

export default function Dashboard() {
  const { active } = useBusiness();
  if (!active) return null;
  return <>
    <div className="overview-header"><div><p className="eyebrow">WORKSPACE OVERVIEW</p><h1>Good to see you.</h1><p className="business-lede">Here is the latest recorded activity for {active.name}.</p></div><div className="overview-header-actions"><Link className="secondary" href="/products"><Boxes size={17}/> Products</Link>{active.role !== "ACCOUNTANT" && <Link className="primary" href="/sales/new"><FilePlus2 size={17}/> New sale</Link>}</div></div>
    <div className="overview-section-title"><h2>At a glance</h2><span>Live workspace data</span></div>
    <InventorySummary key={active.id} business={active} />
    <TransactionSummary key={`transactions:${active.id}`} business={active} />
    {active.role !== "EMPLOYEE" && <ExpenseTotal key={`expenses:${active.id}`} business={active} />}
    <BalanceSummary key={`customers:${active.id}`} businessId={active.id} party="customer" />
    {active.role !== "EMPLOYEE" &&
      <BalanceSummary key={`suppliers:${active.id}`} businessId={active.id} party="supplier" />}
    {active.role !== "EMPLOYEE" && <FinancialSummary key={`finance:${active.id}`} businessId={active.id} />}
    <section className="business-card overview-empty quick-actions">
      <div className="overview-section-title"><h2>Continue working</h2><span>Common actions</span></div>
      <div className="business-actions">
        {active.role !== "ACCOUNTANT" && <Link className="quick-action" href="/products/new"><PackagePlus size={19}/> Add product <ArrowUpRight size={16}/></Link>}
        <Link className="quick-action" href="/inventory"><Boxes size={19}/> View inventory <ArrowUpRight size={16}/></Link>
        <Link className="quick-action" href="/settings">Manage settings <ArrowUpRight size={16}/></Link>
      </div>
    </section>
  </>;
}
