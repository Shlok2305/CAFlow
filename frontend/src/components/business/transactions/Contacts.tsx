"use client";

import { useState, type FormEvent } from "react";
import api from "@/lib/api";
import type { BusinessSummary } from "../BusinessProvider";
import { base, Pager, query, requestError, ResourceNotice, SectionHeading, useResource } from "../catalogue/client";
import { CustomerBalance } from "./CustomerPayments";

export type ContactKind = "customers" | "suppliers";
export type Contact = {
  id: string; name: string; email: string | null; phone: string | null; address: string | null;
  gstNumber: string | null; notes: string | null; active: boolean;
};
export const contactName = { customers: "customer", suppliers: "supplier" } as const;
const fields = [
  ["name", "Name", "text", 150], ["email", "Email", "email", 254],
  ["phone", "Phone", "tel", 30], ["gstNumber", "GST number", "text", 15],
] as const;

export function Contacts({ business, kind }: { business: BusinessSummary; kind: ContactKind }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("true");
  const [page, setPage] = useState(1);
  const [expandedCustomers, setExpandedCustomers] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<Contact | "new">();
  const [archive, setArchive] = useState<Contact>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const name = contactName[kind];
  const url = `${base(business.id)}/${kind}`;
  const canEdit = business.role !== "ACCOUNTANT" && (kind === "customers" || business.role !== "EMPLOYEE");
  const resource = useResource<Contact[]>(`${url}?${query({ q: search, active: status, page })}`);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries([...fields.map(([key]) => key), "address", "notes"].map(key => [
      key, String(form.get(key) ?? "").trim() || null,
    ]));
    setPending(true);
    setError("");
    try {
      if (editing === "new") {
        await api.post(url, payload);
        setStatus("true");
        setSearch("");
        setPage(1);
      } else if (editing) {
        await api.patch(`${url}/${editing.id}`, payload);
      }
      setEditing(undefined);
      resource.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }

  async function confirmArchive(contact: Contact) {
    setPending(true);
    setError("");
    try {
      await api.delete(`${url}/${contact.id}`);
      setArchive(undefined);
      if (editing && editing !== "new" && editing.id === contact.id) setEditing(undefined);
      if (page > 1 && resource.response?.data.length === 1) setPage(page - 1);
      resource.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }

  if (kind === "suppliers" && business.role === "EMPLOYEE")
    return <p role="alert" className="notice error">Your role cannot access suppliers.</p>;

  return <>
    <SectionHeading title={kind === "customers" ? "Customers" : "Suppliers"} description={`Manage ${name} records for ${business.name}.`}>
      {canEdit && <button type="button" className="primary" disabled={pending} onClick={() => {
        setEditing("new"); setArchive(undefined); setError("");
      }}>Add {name}</button>}
    </SectionHeading>
    {editing && <form key={editing === "new" ? "new" : editing.id} className="business-card catalogue-panel" onSubmit={save} aria-busy={pending}>
      <div className="catalogue-subheading"><h2>{editing === "new" ? "New" : "Edit"} {name}</h2></div>
      <fieldset className="business-fields" disabled={pending}>
        {fields.map(([key, label, type, max]) => <label key={key}>{label}<input name={key} type={type}
          maxLength={max} required={key === "name"} defaultValue={editing === "new" ? "" : editing[key] ?? ""} /></label>)}
        {(["address", "notes"] as const).map(key => <label key={key} className="field-wide">{key === "address" ? "Address" : "Notes"}
          <textarea name={key} rows={3} maxLength={key === "address" ? 500 : 2000}
            defaultValue={editing === "new" ? "" : editing[key] ?? ""} /></label>)}
      </fieldset>
      <div className="business-actions">
        <button className="primary" disabled={pending}>{pending ? "Saving…" : `Save ${name}`}</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => { setEditing(undefined); setError(""); }}>Cancel</button>
      </div>
    </form>}
    {archive && <section className="business-card catalogue-panel" aria-label="Confirm archive">
      <p className="business-lede">Archive {archive.name}? Existing documents will keep their references.</p>
      <div className="business-actions">
        <button type="button" className="primary" disabled={pending} onClick={() => void confirmArchive(archive)}>Confirm archive</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => { setArchive(undefined); setError(""); }}>Keep {name}</button>
      </div>
    </section>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Search {kind}<input maxLength={100} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Status<select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="true">Active</option><option value="false">Archived</option><option value="all">All</option>
        </select></label>
      </div>
      <ResourceNotice {...resource} />
      {resource.response?.data.length === 0 && <p className="catalogue-empty">No {kind} match these filters.</p>}
      {!!resource.response?.data.length && <div className="catalogue-scroll"><table className="catalogue-table">
        <thead><tr><th>Name</th><th>Contact</th><th>GST number</th><th>Status</th><th>Details</th></tr></thead>
        <tbody>{resource.response.data.map(contact => <tr key={contact.id}>
          <th scope="row">{contact.name}</th>
          <td>{contact.email ?? "—"}{contact.phone && <small>{contact.phone}</small>}</td>
          <td>{contact.gstNumber ?? "—"}</td>
          <td><span className="catalogue-chip">{contact.active ? "Active" : "Archived"}</span></td>
          <td>
            <details onToggle={event => {
              const open = event.currentTarget.open;
              if (kind === "customers") setExpandedCustomers(previous => {
                const next = new Set(previous);
                if (open) next.add(contact.id);
                else next.delete(contact.id);
                return next;
              });
            }}>
              <summary>View details</summary><p>{contact.address ?? "No address"}</p><p>{contact.notes ?? "No notes"}</p>
              {kind === "customers" && expandedCustomers.has(contact.id) &&
                <CustomerBalance businessId={business.id} customerId={contact.id} />}
            </details>
            {canEdit && contact.active && <div className="business-actions mt-2">
              <button type="button" className="shell-button" aria-label={`Edit ${contact.name}`} disabled={pending}
                onClick={() => { setEditing(contact); setArchive(undefined); setError(""); }}>Edit</button>
              <button type="button" className="shell-button" aria-label={`Archive ${contact.name}`} disabled={pending}
                onClick={() => { setArchive(contact); setEditing(undefined); setError(""); }}>Archive</button>
            </div>}
          </td>
        </tr>)}</tbody>
      </table></div>}
      <Pager pagination={resource.response?.pagination} change={setPage} />
    </section>
  </>;
}
