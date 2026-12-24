"use client";
import Select from "@/components/ui/Select";

import Link from "next/link";
import { useRef, useState } from "react";
import api from "@/lib/api";
import { ConfirmDialog } from "@/components/ui";
import type { BusinessSummary } from "../BusinessProvider";
import { base, Pager, query, requestError, ResourceNotice, SectionHeading, stock, useResource } from "../catalogue/client";
import { DocumentForm } from "./DocumentForm";
import { Payments } from "./Payments";
import { stateName } from "../compliance/gst";
import { canReadTrade, canWriteDocument, documentDate, documentMoney, documentTitle, statuses, type DocumentKind, type TradeDocument } from "./document";

export function TransactionSummary({ business }: { business: BusinessSummary }) {
  const result = useResource<{ salesTotal: string; purchaseTotal?: string }>(`${base(business.id)}/transactions/summary`);
  if (!result.response) return <ResourceNotice {...result} />;
  const data = result.response.data;
  return <div className="catalogue-metrics trade-metrics">
    <Link href="/sales" className="business-card"><span>Posted sales</span><strong>{documentMoney(data.salesTotal)}</strong></Link>
    {data.purchaseTotal !== undefined && <Link href="/purchases" className="business-card">
      <span>Posted purchases</span><strong>{documentMoney(data.purchaseTotal)}</strong>
    </Link>}
  </div>;
}

export function Documents({ business, kind }: { business: BusinessSummary; kind: DocumentKind }) {
  if (!canReadTrade(business, kind)) return <p role="alert" className="notice error">Your role cannot access purchases.</p>;
  return <DocumentList business={business} kind={kind} />;
}

function DocumentList({ business, kind }: { business: BusinessSummary; kind: DocumentKind }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const info = documentTitle[kind];
  const resource = useResource<TradeDocument[]>(`${base(business.id)}/${kind}?${query({ q: search, status, page })}`);
  return <>
    <SectionHeading title={info.plural} description={kind === "purchases" ? "Track purchases and received stock." : "Manage sales invoices and posted stock deductions."}>
      {canWriteDocument(business, kind) && <Link className="primary" href={`/${kind}/new`}>
        {kind === "purchases" ? "New purchase" : "New sales invoice"}
      </Link>}
    </SectionHeading>
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Search documents<input maxLength={100} placeholder={`Number or ${info.party.toLowerCase()}`}
          value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Status<Select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {statuses.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select></label>
      </div>
      <ResourceNotice {...resource} />
      {resource.response?.data.length === 0 && <p className="catalogue-empty">No documents match these filters.</p>}
      {!!resource.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>Number</th><th>Date</th><th>{info.party}</th><th>Status</th><th>Total</th></tr></thead>
        <tbody>{resource.response.data.map(item => <tr key={item.id}>
          <th scope="row"><Link href={`/${kind}/${item.id}`} className="text-link">{item.number}</Link></th>
          <td>{documentDate(item.date)}</td><td>{item.partyName ?? "Walk-in customer"}</td>
          <td><DocumentBadge status={item.status} /></td><td>{documentMoney(item.total)}</td>
        </tr>)}</tbody>
      </table></div>}
      <Pager pagination={resource.response?.pagination} change={setPage} />
    </section>
  </>;
}

function DocumentBadge({ status }: { status: TradeDocument["status"] }) {
  return <span className={`catalogue-chip trade-status-${status.toLowerCase()}`}>{statuses.find(item => item.value === status)?.label}</span>;
}

export function DocumentRecord({ business, kind, id }: { business: BusinessSummary; kind: DocumentKind; id: string }) {
  if (!canReadTrade(business, kind)) return <p role="alert" className="notice error">Your role cannot access purchases.</p>;
  return <DocumentResource business={business} kind={kind} id={id} />;
}

function DocumentResource({ business, kind, id }: { business: BusinessSummary; kind: DocumentKind; id: string }) {
  const url = `${base(business.id)}/${kind}/${id}`;
  const resource = useResource<TradeDocument>(url);
  if (!resource.response) return <ResourceNotice {...resource} />;
  return <DocumentDetail business={business} kind={kind} initial={resource.response.data} url={url} reload={resource.reload} />;
}

function DocumentDetail({ business, kind, initial, url, reload }: {
  business: BusinessSummary; kind: DocumentKind; initial: TradeDocument; url: string; reload: () => void;
}) {
  const [document, setDocument] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const transitioning = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const info = documentTitle[kind];
  const isDraft = document.status === "DRAFT";
  const isCancelled = document.status === "CANCELLED";
  const canPost = isDraft && canWriteDocument(business, kind);
  const canCancel = !isCancelled && (business.role === "OWNER" || business.role === "ADMIN");

  async function transition(action: "post" | "cancel") {
    if (transitioning.current) return;
    transitioning.current = true;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const { data } = await api.post<{ data: TradeDocument }>(`${url}/${action}`, {});
      setDocument(data.data);
      setConfirming(false);
      setMessage(action === "post" ? "Document posted." : "Document cancelled.");
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      transitioning.current = false;
      setPending(false);
    }
  }

  if (editing) return <DocumentForm business={business} kind={kind} existing={document} onSaved={() => {
    setEditing(false); reload();
  }} />;
  return <>
    <div className="trade-screen">
      <SectionHeading title={document.number} description={kind === "sales" ? "Sales invoice" : "Purchase document"}>
        <Link className="secondary" href={`/${kind}`}>Back to {kind}</Link>
        {canPost && <button type="button" className="secondary" disabled={pending} onClick={() => setEditing(true)}>Edit draft</button>}
        {canPost && <button type="button" className="primary" disabled={pending} onClick={() => void transition("post")}>Post {info.singular}</button>}
        {kind === "sales" && <button type="button" className="secondary" onClick={() => window.print()}>Print invoice</button>}
        {canCancel && !confirming && <button type="button" className="secondary" disabled={pending} onClick={() => setConfirming(true)}>Cancel document</button>}
      </SectionHeading>
      <ConfirmDialog open={confirming} title="Cancel document" description={isDraft ? "Cancel this draft?" : "Cancel this posted document and reverse its stock movements?"}
        confirmLabel="Cancel document" busy={pending} close={() => setConfirming(false)} confirm={() => void transition("cancel")} />
      {message && <p className="notice success" role="status">{message}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
    </div>
    <article className={`business-card trade-document${kind === "sales" ? " print-invoice" : ""}`}>
      <header className="trade-document-header">
        <div><p className="trade-document-name">{business.name}</p><h2>{kind === "sales" ? "Sales invoice" : "Purchase"} {document.number}</h2></div>
        <DocumentBadge status={document.status} />
      </header>
      <dl className="catalogue-meta">
        <div><dt>{info.party}</dt><dd>{document.partyName ?? "Walk-in customer"}</dd></div>
        <div><dt>Transaction date</dt><dd>{documentDate(document.date)}</dd></div>
        {document.postedAt && <div><dt>Posted</dt><dd>{documentDate(document.postedAt)}</dd></div>}
        {document.cancelledAt && <div><dt>Cancelled</dt><dd>{documentDate(document.cancelledAt)}</dd></div>}
      </dl>
      {document.gstSnapshot ? <dl className="catalogue-meta">
        <div><dt>Legal business name</dt><dd>{document.gstSnapshot.legalBusinessName}</dd></div>
        <div><dt>Supplier GSTIN</dt><dd>{document.gstSnapshot.supplierGstin}</dd></div>
        <div><dt>Recipient GSTIN</dt><dd>{document.gstSnapshot.recipientGstin ?? "—"}</dd></div>
        <div><dt>Place of supply</dt><dd>{document.gstSnapshot.placeOfSupplyStateCode} · {stateName(document.gstSnapshot.placeOfSupplyStateCode)}</dd></div>
        <div><dt>Supply classification</dt><dd>{document.gstSnapshot.transactionType} · {document.gstSnapshot.taxType.replaceAll("_", " + ")}</dd></div>
      </dl> : <p className="hint">This document lacks a structured GST record. Review its tax treatment before using it in a return.</p>}
      <div className="catalogue-scroll trade-document-items"><table className="catalogue-table">
        <thead><tr><th>Item / SKU</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>Tax</th><th>Total</th></tr></thead>
        <tbody>{document.items.map(item => <tr key={item.id}>
          <th scope="row">{item.productName}<small>{[item.sku, item.size, item.color].filter(Boolean).join(" · ")}</small>
            {item.hsnCode && <small>HSN {item.hsnCode}{item.gstRate != null ? ` · GST ${item.gstRate}%` : ""}</small>}</th>
          <td>{stock(item.quantity)} {item.unit}</td><td>{documentMoney(item.unitPrice)}</td><td>{documentMoney(item.discount)}</td>
          <td>{documentMoney(item.tax)}{item.taxRate && <small>{item.taxName ?? "Tax"} · {item.taxRate}%</small>}</td>
          <td>{documentMoney(item.total)}</td>
        </tr>)}</tbody>
      </table></div>
      <dl className="trade-totals">
        <div><dt>Subtotal</dt><dd>{documentMoney(document.subtotal)}</dd></div>
        <div><dt>Discount</dt><dd>{documentMoney(document.discount)}</dd></div>
        <div><dt>Tax</dt><dd>{documentMoney(document.tax)}</dd></div>
        {document.gstSnapshot && <>
          <div><dt>Taxable value</dt><dd>{documentMoney(document.gstSnapshot.totals.taxableValue)}</dd></div>
          {(["cgst", "sgst", "utgst", "igst"] as const).map(code => <div key={code}>
            <dt>{code.toUpperCase()}</dt><dd>{documentMoney(document.gstSnapshot!.totals[code])}</dd>
          </div>)}
        </>}
        <div><dt>Grand total</dt><dd>{documentMoney(document.total)}</dd></div>
      </dl>
      {document.notes && <section className="trade-notes"><h3>Notes</h3><p>{document.notes}</p></section>}
      {kind === "sales" && <p className="hint">Internal business document. GST compliance has not been verified.</p>}
    </article>
    {!isDraft && <Payments business={business} documentId={document.id} kind={kind}
      posted={!isCancelled} key={document.status} />}
  </>;
}
