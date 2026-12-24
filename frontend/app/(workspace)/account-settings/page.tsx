"use client";

import { useState, type FormEvent } from "react";
import AccountSecurity from "@/components/AccountSecurity";
import { useAuth } from "@/components/AuthProvider";
import { SectionHeading } from "@/components/business/catalogue/client";
import api from "@/lib/api";

export default function AccountSettings() {
  const { state, verify } = useAuth();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; text: string }>();

  if (state.status !== "authenticated") return null;
  const { user } = state;

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (name.length < 2 || name.length > 100) {
      setFeedback({ kind: "error", text: "Enter a name between 2 and 100 characters." });
      return;
    }

    setSaving(true);
    setFeedback(undefined);
    try {
      await api.patch("/auth/me", { name });
    } catch {
      setFeedback({ kind: "error", text: "Could not save your name. Try again." });
      return;
    } finally {
      setSaving(false);
    }
    setFeedback({ kind: "success", text: "Display name saved." });
    await verify().catch(() => {});
  }

  return <div className="account-settings-layout">
    <SectionHeading title="Account settings" description="Manage your personal profile and password." />
    <section className="business-card">
      <div className="catalogue-subheading"><h2>Personal profile</h2></div>
      <form key={user.id} onSubmit={saveName} aria-busy={saving}>
        <label>Display name<input name="name" autoComplete="name" minLength={2} maxLength={100} defaultValue={user.name} required /></label>
        <label>Sign-in email<input type="email" value={user.email} readOnly /></label>
        {feedback && <p className={`notice ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>{feedback.text}</p>}
        <div className="business-actions"><button className="primary" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button></div>
      </form>
    </section>
    <AccountSecurity />
  </div>;
}
