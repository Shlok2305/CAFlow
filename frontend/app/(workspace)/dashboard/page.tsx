"use client";

import Link from "next/link";
import { useBusiness } from "@/components/business/BusinessProvider";
import { InventorySummary } from "@/components/business/catalogue/Inventory";
import { TransactionSummary } from "@/components/business/transactions/Documents";

export default function Dashboard() {
  const { active } = useBusiness();
  if (!active) return null;
  return <>
    <h1>{active.name}</h1>
    <p className="business-lede">Business overview</p>
    <InventorySummary key={active.id} business={active} />
    <TransactionSummary key={`transactions:${active.id}`} business={active} />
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
