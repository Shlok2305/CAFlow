"use client";

import Link from "next/link";
import { useBusiness } from "@/components/business/BusinessProvider";
import { InventorySummary } from "@/components/business/catalogue/Inventory";
import { TransactionSummary } from "@/components/business/transactions/Documents";
import { ExpenseTotal } from "@/components/business/expenses/Expenses";
import { BalanceSummary } from "@/components/business/transactions/Payments";
import { FinancialSummary } from "@/components/business/reports/FinancialSummary";

export default function Dashboard() {
  const { active } = useBusiness();
  if (!active) return null;
  return <>
    <h1>{active.name}</h1>
    <p className="business-lede">Business overview</p>
    <InventorySummary key={active.id} business={active} />
    <TransactionSummary key={`transactions:${active.id}`} business={active} />
    {active.role !== "EMPLOYEE" && <ExpenseTotal key={`expenses:${active.id}`} business={active} />}
    <BalanceSummary key={`customers:${active.id}`} businessId={active.id} party="customer" />
    {active.role !== "EMPLOYEE" &&
      <BalanceSummary key={`suppliers:${active.id}`} businessId={active.id} party="supplier" />}
    {active.role !== "EMPLOYEE" && <FinancialSummary key={`finance:${active.id}`} businessId={active.id} />}
    <section className="business-card overview-empty">
      <h2>Manage your workspace</h2>
      <div className="business-actions">
        <Link className="secondary" href="/products">View products</Link>
        <Link className="secondary" href="/inventory">View inventory</Link>
        <Link className="secondary" href="/settings">Open business settings</Link>
      </div>
    </section>
  </>;
}
