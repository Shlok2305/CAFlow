"use client";
import Select from "@/components/ui/Select";

import { useRef, useState, type FormEvent } from "react";
import api from "@/lib/api";
import { Badge, ConfirmDialog } from "@/components/ui";
import type { BusinessSummary } from "../BusinessProvider";
import { base, requestError, ResourceNotice, useResource } from "../catalogue/client";
import { documentDate, documentMoney, localDate, canWriteDocument, type DocumentKind } from "./document";

const methods = { CASH: "Cash", UPI: "UPI", CARD: "Card", BANK_TRANSFER: "Bank transfer", OTHER: "Other" };
const statuses = { UNPAID: "Unpaid", PARTIALLY_PAID: "Partially paid", PAID: "Paid" };
type Balance = { paidAmount: string; outstanding: string };
type Payment = {
  id: string; amount: string; date: string; paymentMethod: keyof typeof methods;
  reference: string | null; notes: string | null; cancelledAt: string | null;
};
type History = Balance & { payments: Payment[]; paymentStatus: keyof typeof statuses };

type Party = "customer" | "supplier";

export function ContactBalance({ businessId, contactId, party }: {
  businessId: string; contactId: string; party: Party;
}) {
  const resource = useResource<Balance>(`${base(businessId)}/${party}s/${contactId}/balance`);
  return resource.response
    ? <p>Outstanding balance <strong>{documentMoney(resource.response.data.outstanding)}</strong></p>
    : <ResourceNotice {...resource} />;
}

export function BalanceSummary({ businessId, party }: { businessId: string; party: Party }) {
  const resource = useResource<Balance>(`${base(businessId)}/${party}-balances/summary`);
  if (!resource.response) return <ResourceNotice {...resource} />;
  return <div className="catalogue-metrics trade-metrics"><div className="business-card">
    <span>{party === "supplier" ? "Outstanding supplier payables" : "Outstanding customer balances"}</span>
    <strong>{documentMoney(resource.response.data.outstanding)}</strong>
    <small>{party === "supplier" ? "Payments made" : "Payments received"}: {documentMoney(resource.response.data.paidAmount)}</small>
  </div></div>;
}

export function Payments({ business, documentId, kind, posted }: {
  business: BusinessSummary; documentId: string; kind: DocumentKind; posted: boolean;
}) {
  const path = `${base(business.id)}/${kind}/${documentId}/payments`;
  const title = kind === "sales" ? "Customer payments" : "Supplier payments";
  const resource = useResource<History>(path);
  const data = resource.response?.data;
  const [requestId, setRequestId] = useState<string>();
  const [cancelling, setCancelling] = useState<Payment>();
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const canCancel = business.role === "OWNER" || business.role === "ADMIN";
  const canRecord = posted && canWriteDocument(business, kind) && data && data.paymentStatus !== "PAID";

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requestId || submitting.current) return;
    submitting.current = true;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    setPending(true);
    setError("");
    try {
      await api.post(path, {
        requestId, amount: field("amount"), date: field("date"),
        paymentMethod: field("paymentMethod"),
        reference: field("reference") || undefined, notes: field("notes") || undefined,
      }, { timeout: 10000 });
      setRequestId(undefined);
      resource.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  async function cancel() {
    if (!cancelling || pending) return;
    setPending(true);
    setError("");
    try {
      await api.post(`${path}/${cancelling.id}/cancel`, {}, { timeout: 10000 });
      setCancelling(undefined);
      resource.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }

  return <section className="business-card catalogue-panel trade-screen" aria-label={title}>
    <div className="catalogue-subheading"><h2>{title}</h2>
      {canRecord && !requestId && <button className="primary" disabled={pending} onClick={() => {
        setRequestId(crypto.randomUUID()); setCancelling(undefined); setError("");
      }}>Record payment</button>}
    </div>
    <ResourceNotice {...resource} />
    {data && posted && <dl className="catalogue-meta">
      <div><dt>Payment status</dt><dd><Badge tone={data.paymentStatus === "PAID" ? "success" : data.paymentStatus === "PARTIALLY_PAID" ? "warning" : "neutral"}>{statuses[data.paymentStatus]}</Badge></dd></div>
      <div><dt>Paid amount</dt><dd>{documentMoney(data.paidAmount)}</dd></div>
      <div><dt>Outstanding balance</dt><dd>{documentMoney(data.outstanding)}</dd></div>
    </dl>}
    {requestId && <form className="catalogue-inline-form" onSubmit={record} aria-busy={pending} aria-describedby={error ? "payment-form-error" : undefined}>
      <fieldset className="business-fields" disabled={pending}>
        <label>Amount (INR)<input name="amount" required inputMode="decimal" pattern="[0-9]{1,16}(\.[0-9]{1,2})?" defaultValue={data?.outstanding} /></label>
        <label>Payment date<input name="date" type="date" required defaultValue={localDate()} /></label>
        <label>Payment method<Select name="paymentMethod">
          {Object.entries(methods).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </Select></label>
        <label>Reference<input name="reference" maxLength={120} /></label>
        <label className="field-wide">Notes<textarea name="notes" maxLength={2000} rows={2} /></label>
      </fieldset>
      <div className="business-actions">
        <button className="primary" disabled={pending}>{pending ? "Saving…" : "Save payment"}</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => {
          if (error) resource.reload();
          setRequestId(undefined); setError("");
        }}>Close</button>
      </div>
    </form>}
    <ConfirmDialog open={!!cancelling} title="Cancel payment" description={`Cancel the ${documentMoney(cancelling?.amount ?? "0")} payment?`}
      confirmLabel="Cancel payment" busy={pending} close={() => setCancelling(undefined)} confirm={() => void cancel()} />
    {error && <p id="payment-form-error" className="notice error" role="alert">{error}</p>}
    {data && data.payments.length === 0 && <p className="catalogue-empty">No payments recorded.</p>}
    {!!data?.payments.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
      <thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Status</th><th>Details</th>{canCancel && <th>Actions</th>}</tr></thead>
      <tbody>{data.payments.map(payment => <tr key={payment.id}>
        <th scope="row">{documentDate(payment.date)}</th><td>{methods[payment.paymentMethod]}</td>
        <td>{documentMoney(payment.amount)}</td><td><Badge tone={payment.cancelledAt ? "error" : "success"}>{payment.cancelledAt ? "Cancelled" : "Recorded"}</Badge></td>
        <td>{payment.reference ?? "—"}{payment.notes && <small>{payment.notes}</small>}</td>
        {canCancel && <td>{!payment.cancelledAt && <button className="shell-button" disabled={pending}
          onClick={() => { setCancelling(payment); setRequestId(undefined); setError(""); }}>Cancel payment</button>}</td>}
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
