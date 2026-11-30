"use client";

import { useEffect, useState } from "react";
import BusinessForm, { businessError } from "@/components/business/BusinessForm";
import { type BusinessProfile, type BusinessSummary, useBusiness } from "@/components/business/BusinessProvider";
import api from "@/lib/api";

type Details = BusinessProfile & BusinessSummary;

function BusinessSettings({ id }: { id: string }) {
  const { saveSummary } = useBusiness();
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ data: Details }>(`/businesses/${id}`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setDetails(data.data); })
      .catch(failure => { if (!controller.signal.aborted) setError(businessError(failure)); });
    return () => controller.abort();
  }, [id]);
  if (error) return <p className="notice error" role="alert">{error}</p>;
  if (!details) return <p role="status">Loading business profile…</p>;
  const canEdit = details.role === "OWNER" || details.role === "ADMIN";
  return <>
    {!canEdit && <p className="business-lede">Only owners and admins can edit this profile.</p>}
    <section className="business-card">
      <BusinessForm profile={details} disabled={!canEdit} action="Save changes" onSave={async profile => {
        setSaved(false);
        const { data } = await api.patch<{ data: Details }>(`/businesses/${id}`, profile);
        setDetails(data.data);
        saveSummary(data.data);
        setSaved(true);
      }} />
      {saved && <p className="save-confirmation" role="status">Business profile saved.</p>}
    </section>
  </>;
}

export default function Settings() {
  const { active } = useBusiness();
  return <>
    <h1>Business settings</h1>
    <p className="business-lede">Manage the profile and contact details for {active?.name}.</p>
    {active && <BusinessSettings key={active.id} id={active.id} />}
  </>;
}
