"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import BusinessForm from "@/components/business/BusinessForm";
import { type BusinessSummary, useBusiness } from "@/components/business/BusinessProvider";
import api from "@/lib/api";

export default function Onboarding() {
  const { active, saveSummary } = useBusiness();
  const router = useRouter();
  return <>
    <h1>{active ? "Add a business" : "Set up your business"}</h1>
    <p className="business-lede">Enter a few details to create your workspace.</p>
    <section className="business-card">
      <BusinessForm action="Create business" onSave={async profile => {
        const { data } = await api.post<{ data: BusinessSummary }>("/businesses", profile);
        saveSummary(data.data, true);
        router.replace("/dashboard");
      }}>
        {active && <Link className="secondary" href="/dashboard">Cancel</Link>}
      </BusinessForm>
    </section>
  </>;
}
