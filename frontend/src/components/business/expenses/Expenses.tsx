"use client";
import Select from "@/components/ui/Select";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import api from "@/lib/api";
import { Badge, ConfirmDialog } from "@/components/ui";
import type { BusinessSummary } from "../BusinessProvider";
import { base, Pager, query, requestError, ResourceNotice, SectionHeading, useResource } from "../catalogue/client";
import { documentDate, documentMoney, localDate } from "../transactions/document";

const categories = {
  RENT: "Rent", UTILITIES: "Utilities", SALARIES: "Salaries", TRANSPORT: "Transport",
  SUPPLIES: "Supplies", MARKETING: "Marketing", MAINTENANCE: "Maintenance", OTHER: "Other",
};
const methods = { CASH: "Cash", UPI: "UPI", CARD: "Card", BANK_TRANSFER: "Bank transfer", OTHER: "Other" };
type Expense = {
  id: string; title: string; category: keyof typeof categories; amount: string; date: string;
  paymentMethod: keyof typeof methods; notes: string | null; cancelledAt: string | null;
  createdBy: { name: string } | null;
};

export function ExpenseTotal({ business }: { business: BusinessSummary }) {
  const result = useResource<{ expenseTotal: string }>(`${base(business.id)}/expenses/summary`);
  if (!result.response) return <ResourceNotice {...result} />;
  return <div className="catalogue-metrics trade-metrics">
    <Link href="/expenses" className="business-card">
      <span>Total expenses</span><strong>{documentMoney(result.response.data.expenseTotal)}</strong>
    </Link>
  </div>;
}

export function Expenses({ business }: { business: BusinessSummary }) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Expense | "new">();
  const [cancelling, setCancelling] = useState<Expense>();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const url = `${base(business.id)}/expenses`;
  const resource = useResource<Expense[], { expenseTotal: string }>(`${url}?${query({ q: search, from, to, page })}`);
  const canManage = business.role === "OWNER" || business.role === "ADMIN";
  const current = editing === "new" ? undefined : editing;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    const payload = {
      title: field("title"), category: field("category"), amount: field("amount"),
      date: field("date"), paymentMethod: field("paymentMethod"), notes: field("notes") || null,
    };
    setPending(true);
    setError("");
    try {
      if (editing === "new") {
        await api.post(url, payload);
        setPage(1);
        setSearch("");
        setFrom("");
        setTo("");
      } else if (editing) {
        await api.patch(`${url}/${editing.id}`, payload);
      }
      setEditing(undefined);
      resource.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function cancelExpense() {
    if (!cancelling || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await api.post(`${url}/${cancelling.id}/cancel`, {});
      setCancelling(undefined);
      resource.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <>
    <SectionHeading title="Expenses" description="Track operating costs for this business.">
      {canManage && <button className="primary" disabled={pending} onClick={() => {
        setEditing("new"); setCancelling(undefined); setError("");
      }}>Add expense</button>}
    </SectionHeading>
    {editing && <form className="business-card catalogue-panel" key={current?.id ?? "new"} onSubmit={save} aria-busy={pending} aria-describedby={error ? "expense-form-error" : undefined}>
      <div className="catalogue-subheading"><h2>{current ? "Edit expense" : "New expense"}</h2></div>
      <fieldset disabled={pending} className="business-fields">
        <label>Title<input name="title" required maxLength={150} defaultValue={current?.title} /></label>
        <label>Category<Select name="category" defaultValue={current?.category ?? "OTHER"}>
          {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select></label>
        <label>Amount (INR)<input name="amount" required inputMode="decimal"
          pattern="[0-9]{1,16}(\.[0-9]{1,2})?" title="Enter an amount with up to two decimal places" defaultValue={current?.amount} /></label>
        <label>Expense date<input name="date" type="date" required defaultValue={current?.date ?? localDate()} /></label>
        <label>Payment method<Select name="paymentMethod" defaultValue={current?.paymentMethod ?? "CASH"}>
          {Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select></label>
        <label className="field-wide">Notes <span>Optional</span><textarea name="notes" rows={3} maxLength={2000} defaultValue={current?.notes ?? ""} /></label>
      </fieldset>
      <div className="business-actions">
        <button className="primary" disabled={pending}>{pending ? "Saving…" : "Save expense"}</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => { setEditing(undefined); setError(""); }}>Discard</button>
      </div>
    </form>}
    <ConfirmDialog open={!!cancelling} title="Cancel expense" description={`Cancel ${cancelling?.title ?? "this expense"}? It will remain in history and be excluded from totals.`}
      confirmLabel="Cancel expense" busy={pending} close={() => { setCancelling(undefined); setError(""); }} confirm={() => void cancelExpense()} />
    {error && <p id="expense-form-error" role="alert" className="notice error">{error}</p>}
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Search expenses<input value={search} maxLength={100} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>From<input type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setPage(1); }} /></label>
        <label>To<input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setPage(1); }} /></label>
      </div>
      <ResourceNotice {...resource} />
      {resource.response && <p className="business-lede">Filtered expense total <strong>{documentMoney(resource.response.expenseTotal)}</strong></p>}
      {resource.response?.data.length === 0 && <p className="catalogue-empty">No expenses match these filters.</p>}
      {!!resource.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>Expense</th><th>Date</th><th>Category</th><th>Method</th><th>Amount</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead>
        <tbody>{resource.response.data.map(item => <tr key={item.id}>
          <th scope="row">{item.title}{item.notes && <small>{item.notes}</small>}</th>
          <td>{documentDate(item.date)}</td><td>{categories[item.category]}</td><td>{methods[item.paymentMethod]}</td>
          <td>{documentMoney(item.amount)}</td><td><Badge tone={item.cancelledAt ? "error" : "success"}>{item.cancelledAt ? "Cancelled" : "Recorded"}</Badge></td>
          {canManage && <td>{!item.cancelledAt && <div className="business-actions">
            <button className="shell-button" aria-label={`Edit ${item.title}`} disabled={pending} onClick={() => {
              setEditing(item); setCancelling(undefined); setError("");
            }}>Edit</button>
            <button className="shell-button" aria-label={`Cancel ${item.title}`} disabled={pending} onClick={() => {
              setCancelling(item); setEditing(undefined); setError("");
            }}>Cancel</button>
          </div>}</td>}
        </tr>)}</tbody>
      </table></div>}
      <Pager pagination={resource.response?.pagination} change={setPage} />
    </section>
  </>;
}
