"use client";
import Select from "@/components/ui/Select";

import { useState, type FormEvent } from "react";
import { requestError } from "../catalogue/client";
import { StateOptions, type GstProfile } from "./gst";

export function GstSettings({ profile, canEdit, save }: {
  profile: GstProfile; canEdit: boolean; save: (input: GstProfile) => Promise<void>;
}) {
  const [status, setStatus] = useState(profile.gstRegistrationStatus ?? "");
  const [scheme, setScheme] = useState(profile.gstScheme ?? "");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const registered = status === "REGISTERED";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim() || null;
    const gstNumber = registered ? value("gstNumber")?.toUpperCase() ?? null : null;
    const gstStateCode = value("gstStateCode");
    if (gstNumber && !gstNumber.startsWith(gstStateCode ?? "invalid")) {
      setError("The GSTIN must start with the selected state code.");
      return;
    }
    setPending(true); setError(""); setResult("");
    try {
      await save({
        gstRegistrationStatus: status as GstProfile["gstRegistrationStatus"],
        gstNumber, gstStateCode, gstLegalName: value("gstLegalName"),
        gstScheme: registered ? scheme as GstProfile["gstScheme"] : null,
        gstFilingFrequency: registered ? value("gstFilingFrequency") as GstProfile["gstFilingFrequency"] : null,
      });
      setResult("GST profile saved.");
    } catch (failure) { setError(requestError(failure)); }
    finally { setPending(false); }
  }

  return <section className="business-card catalogue-panel" aria-label="GST registration">
    <div className="catalogue-subheading"><h2>GST registration</h2></div>
    <p className="business-lede">GSTIN checks cover format and state code. Confirm registration on the GST Portal.</p>
    <form onSubmit={submit} aria-busy={pending}>
      <fieldset className="business-fields" disabled={pending || !canEdit}>
        <label>Registration status<Select required value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">Choose registration status</option><option value="UNREGISTERED">Unregistered</option>
          <option value="REGISTERED">Registered</option>
        </Select></label>
        <label>Legal business name<input name="gstLegalName" maxLength={150} required={registered} defaultValue={profile.gstLegalName ?? ""} /></label>
        <label>State and state code<Select name="gstStateCode" required={registered} defaultValue={profile.gstStateCode ?? ""}><StateOptions /></Select></label>
        {registered && <>
          <label>GSTIN<input name="gstNumber" minLength={15} maxLength={15} required autoCapitalize="characters" defaultValue={profile.gstNumber ?? ""} /></label>
          <label>Registration scheme<Select required value={scheme} onChange={event => setScheme(event.target.value)}>
            <option value="">Choose a scheme</option><option value="REGULAR">Regular</option>
            <option value="COMPOSITION">Composition</option><option value="OTHER">Other</option>
          </Select></label>
          <label>Filing frequency<Select name="gstFilingFrequency" required defaultValue={profile.gstFilingFrequency ?? ""}>
            <option value="">Choose a frequency</option><option value="MONTHLY">Monthly</option>
            <option value="QUARTERLY">Quarterly</option><option value="OTHER">Other</option>
          </Select></label>
        </>}
      </fieldset>
      {registered && scheme && scheme !== "REGULAR" && <p role="status" className="notice financial-warning">GST calculation is unavailable for this registration scheme.</p>}
      {error && <p role="alert" className="notice error">{error}</p>}
      {result && <p role="status" className="save-confirmation">{result}</p>}
      {canEdit && <div><button className="primary" disabled={pending}>{pending ? "Saving…" : "Save GST profile"}</button></div>}
    </form>
  </section>;
}
