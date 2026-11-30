"use client";

import Link from "next/link";
import { useBusiness } from "@/components/business/BusinessProvider";

export default function Dashboard() {
  const { active } = useBusiness();
  if (!active) return null;
  return <>
    <h1>{active.name}</h1>
    <p className="business-lede">Business overview</p>
    <section className="business-card overview-empty">
      <h2>Your workspace is ready</h2>
      <p>Review your business profile in Settings. Products, inventory and activity will appear as those modules become available.</p>
      <Link className="secondary" href="/settings">Open business settings</Link>
    </section>
  </>;
}
