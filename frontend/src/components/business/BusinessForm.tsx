"use client";
import Select from "@/components/ui/Select";

import { useState, type FormEvent, type ReactNode } from "react";
import { isAxiosError } from "axios";
import type { BusinessProfile } from "./BusinessProvider";

export function businessError(error: unknown) {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401) return "Your session has expired. Sign in again.";
    if (status === 403) return "You don’t have permission to make this change.";
    if (status === 404) return "This business is no longer available.";
    if (status === 400) return "Check the business details and try again.";
  }
  return "We couldn’t reach your workspace. Try again.";
}

export default function BusinessForm({ profile, action, onSave, disabled = false, hideGstNumber = false, children }: {
  profile?: BusinessProfile;
  action: string;
  onSave: (profile: BusinessProfile) => Promise<void>;
  disabled?: boolean;
  hideGstNumber?: boolean;
  children?: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    const name = field("name");
    const phone = field("phone");
    const gstNumber = hideGstNumber ? "" : field("gstNumber").toUpperCase();
    if (name.length < 2) return setError("Enter a business name of at least two characters.");
    if (phone && (!/^\+?[\d ()-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ""))))
      return setError("Enter a phone number with 7 to 15 digits.");
    if (gstNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstNumber))
      return setError("Enter a GST number in the standard 15-character format.");
    setSaving(true);
    setError("");
    try {
      await onSave({
        name, businessType: field("businessType") === "CLOTHING" ? "CLOTHING" : "RETAIL",
        email: field("email") || null, phone: phone || null,
        address: field("address") || null, gstNumber: gstNumber || null,
      });
    } catch (failure) {
      setError(businessError(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="business-form" onSubmit={submit} aria-busy={saving}>
      <fieldset disabled={saving || disabled}>
        <div className="business-fields">
          <label>Business name<input name="name" required minLength={2} maxLength={120} defaultValue={profile?.name} /></label>
          <label>Business type<Select name="businessType" defaultValue={profile?.businessType ?? "RETAIL"}>
            <option value="RETAIL">Retail</option><option value="CLOTHING">Clothing</option>
          </Select></label>
          <label>Business email <span>Optional</span><input name="email" type="email" maxLength={255} defaultValue={profile?.email ?? ""} /></label>
          <label>Phone number <span>Optional</span><input name="phone" type="tel" maxLength={24} defaultValue={profile?.phone ?? ""} /></label>
          <label className="field-wide">Address <span>Optional</span><textarea name="address" rows={3} maxLength={500} defaultValue={profile?.address ?? ""} /></label>
          {!hideGstNumber && <label>GST number <span>Optional</span><input name="gstNumber" maxLength={15} autoCapitalize="characters" defaultValue={profile?.gstNumber ?? ""} /></label>}
        </div>
      </fieldset>
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="business-actions">
        {!disabled && <button className="primary" disabled={saving}>{saving ? "Saving…" : action}</button>}
        {children}
      </div>
    </form>
  );
}
