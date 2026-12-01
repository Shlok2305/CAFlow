"use client";

import { useEffect, useState } from "react";
import BusinessForm, { businessError } from "@/components/business/BusinessForm";
import { type BusinessProfile, type BusinessSummary, useBusiness } from "@/components/business/BusinessProvider";
import api from "@/lib/api";
import { GstSettings } from "@/components/business/compliance/GstSettings";
import type { GstProfile } from "@/components/business/compliance/gst";
import AccountSecurity from "@/components/AccountSecurity";
import TeamManagement from "@/components/business/TeamManagement";
import ActivityLog from "@/components/business/ActivityLog";
import { SectionHeading } from "@/components/business/catalogue/client";
import { Building2, FileClock, KeyRound, ReceiptText, UsersRound } from "lucide-react";

type Details = BusinessProfile & BusinessSummary & GstProfile;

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
    <section className="business-card" id="profile"><div className="catalogue-subheading"><h2>Business profile</h2></div>
      <BusinessForm profile={details} disabled={!canEdit} hideGstNumber action="Save changes" onSave={async ({ name, businessType, email, phone, address }) => {
        setSaved(false);
        const { data } = await api.patch<{ data: Details }>(`/businesses/${id}`, { name, businessType, email, phone, address });
        setDetails(data.data);
        saveSummary(data.data);
        setSaved(true);
      }} />
      {saved && <p className="save-confirmation" role="status">Business profile saved.</p>}
    </section>
    {details.role !== "EMPLOYEE" && <div id="gst"><GstSettings profile={details} canEdit={canEdit} save={async profile => {
      const { data } = await api.patch<{ data: Details }>(`/businesses/${id}`, profile);
      setDetails(data.data);
      saveSummary(data.data);
    }} /></div>}
  </>;
}

export default function Settings() {
  const { active } = useBusiness();
  return <>
    <SectionHeading title="Business settings" description={`Manage your workspace, team and account security${active ? ` for ${active.name}` : ""}.`} />
    <nav className="settings-nav" aria-label="Settings sections">
      <a href="#profile"><Building2 size={16} aria-hidden="true" /> Business profile</a>
      {active && active.role !== "EMPLOYEE" && <a href="#gst"><ReceiptText size={16} aria-hidden="true" /> GST registration</a>}
      {(active?.role === "OWNER" || active?.role === "ADMIN") && <a href="#team"><UsersRound size={16} aria-hidden="true" /> Team</a>}
      {(active?.role === "OWNER" || active?.role === "ADMIN") && <a href="#activity"><FileClock size={16} aria-hidden="true" /> Activity</a>}
      <a href="#security"><KeyRound size={16} aria-hidden="true" /> Account security</a>
    </nav>
    {active && <BusinessSettings key={active.id} id={active.id} />}
    {active && (active.role === "OWNER" || active.role === "ADMIN") && <div id="team"><TeamManagement key={active.id} id={active.id} role={active.role} /></div>}
    {active && (active.role === "OWNER" || active.role === "ADMIN") && <div id="activity"><ActivityLog key={`activity-${active.id}`} businessId={active.id} /></div>}
    <div id="security"><AccountSecurity /></div>
  </>;
}
