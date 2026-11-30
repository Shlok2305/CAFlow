"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import api from "@/lib/api";
import type { BusinessSummary } from "../BusinessProvider";
import {
  base, combination, Pager, query, requestError, ResourceNotice, SectionHeading, useResource,
  type InventoryRow, type Response,
} from "../catalogue/client";
import type { Contact } from "./Contacts";
import {
  canWriteDocument, documentTitle, localDate, previewLine, previewMoney,
  type DocumentKind, type TradeDocument,
} from "./document";

type Line = {
  key: number; variantId: string; variantLabel: string; quantity: string;
  unitPrice: string; discount: string; taxRate: string; taxName: string;
};
const newLine = (key: number): Line => ({
  key, variantId: "", variantLabel: "", quantity: "1", unitPrice: "", discount: "", taxRate: "", taxName: "",
});
const requestLine = ({ variantId, quantity, unitPrice, discount, taxRate, taxName }: Line) => ({
  variantId, quantity, unitPrice, discount: discount || "0",
  ...(taxRate ? { taxRate } : {}), taxName: taxName.trim() || null,
});

function PartyPicker({ business, kind, value, label, change }: {
  business: BusinessSummary; kind: DocumentKind; value: string; label: string;
  change: (id: string, label: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const selectId = useId();
  const { party, contactKind } = documentTitle[kind];
  const resource = useResource<Contact[]>(`${base(business.id)}/${contactKind}?${query({ q: search, page, active: "true" })}`);
  const contacts = resource.response?.data ?? [];
  return <div className="trade-picker">
    <label>Find a {party.toLowerCase()}<input maxLength={100} value={search} onChange={event => {
      setSearch(event.target.value); setPage(1);
    }} /></label>
    <div><label htmlFor={selectId}>{party}</label><select id={selectId} name={kind === "purchases" ? "supplierId" : "customerId"} value={value}
      required={kind === "purchases"} onChange={event => {
        const contact = contacts.find(item => item.id === event.target.value);
        change(event.target.value, contact?.name ?? "");
      }}>
      <option value="">{kind === "purchases" ? "Choose a supplier" : "Walk-in customer"}</option>
      {value && !contacts.some(contact => contact.id === value) && <option value={value}>{label}</option>}
      {contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
    </select></div>
    <ResourceNotice {...resource} />
    {resource.response?.data.length === 0 && <p className="hint">No matching {contactKind}. <Link className="text-link" href={`/${contactKind}`}>Manage {contactKind}</Link></p>}
    {(resource.response?.pagination?.totalPages ?? 0) > 1 && <Pager pagination={resource.response?.pagination} change={setPage} />}
  </div>;
}

function LineFields({ business, kind, line, index, update, remove }: {
  business: BusinessSummary; kind: DocumentKind; line: Line; index: number;
  update: (values: Partial<Line>) => void; remove?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const selectId = useId();
  const variants = useResource<InventoryRow[]>(`${base(business.id)}/inventory?${query({ q: search, page })}`);
  const options = variants.response?.data ?? [];
  const estimate = previewLine(line.quantity, line.unitPrice, line.discount, line.taxRate);
  const label = (item: InventoryRow) => `${item.sku} — ${item.product.name} (${combination(item)})`;
  const moneyFields = [
    ["unitPrice", "Unit price", true], ["discount", "Discount", false], ["taxRate", "Tax rate (%)", false],
  ] as const;
  return <fieldset className="business-card trade-line">
    <legend>Line {index + 1}</legend>
    <div className="business-fields">
      <div className="field-wide trade-picker">
        <label>Find a product or SKU<input maxLength={100} value={search} onChange={event => {
          setSearch(event.target.value); setPage(1);
        }} /></label>
        <div><label htmlFor={selectId}>Variant</label><select id={selectId} name="variantId" required value={line.variantId} onChange={event => {
          const chosen = options.find(option => option.id === event.target.value);
          update({
            variantId: event.target.value,
            variantLabel: chosen ? label(chosen) : "",
            unitPrice: (kind === "purchases" ? chosen?.purchaseCost : chosen?.sellingPrice) ?? "",
          });
        }}>
          <option value="">Choose a variant</option>
          {line.variantId && !options.some(option => option.id === line.variantId) &&
            <option value={line.variantId}>{line.variantLabel}</option>}
          {options.map(option => <option key={option.id} value={option.id}>{label(option)}</option>)}
        </select></div>
        <ResourceNotice {...variants} />
        {variants.response?.data.length === 0 && <p className="hint">No matching active variants.</p>}
        {(variants.response?.pagination?.totalPages ?? 0) > 1 && <Pager pagination={variants.response?.pagination} change={setPage} />}
      </div>
      <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required
        value={line.quantity} onChange={event => update({ quantity: event.target.value })} /></label>
      {moneyFields.map(([key, title, required]) => <label key={key}>{title}<input name={key} type="number" min="0" step={key === "taxRate" ? "0.0001" : "0.01"}
        max={key === "taxRate" ? 100 : undefined} required={required} value={line[key]}
        onChange={event => update({ [key]: event.target.value })} /></label>)}
      <label>Tax label<input name="taxName" maxLength={80} value={line.taxName}
        onChange={event => update({ taxName: event.target.value })} /></label>
    </div>
    <div className="catalogue-subheading trade-line-total">
      <span>Estimated line total <strong>{previewMoney(estimate.total)}</strong></span>
      {remove && <button type="button" className="secondary" onClick={remove}>Remove line {index + 1}</button>}
    </div>
  </fieldset>;
}

export function DocumentForm({ business, kind, existing, onSaved }: {
  business: BusinessSummary; kind: DocumentKind; existing?: TradeDocument; onSaved?: () => void;
}) {
  const router = useRouter();
  const originalLines = existing?.items.map((item, index) => ({
    key: index, variantId: item.variantId, variantLabel: `${item.sku} — ${item.productName}`,
    quantity: item.quantity, unitPrice: item.unitPrice, discount: item.discount,
    taxRate: item.taxRate ?? "", taxName: item.taxName ?? "",
  }));
  const active = useRef(false);
  const [lines, setLines] = useState<Line[]>(() => originalLines ?? [newLine(0)]);
  const [nextKey, setNextKey] = useState(lines.length);
  const [party, setParty] = useState({ id: existing?.supplierId ?? existing?.customerId ?? "", label: existing?.partyName ?? "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const lifecycle = active;
    lifecycle.current = true;
    return () => { lifecycle.current = false; };
  }, []);
  const route = `/${kind}`;
  const url = `${base(business.id)}${route}`;
  const totals = lines.map(line => previewLine(line.quantity, line.unitPrice, line.discount, line.taxRate))
    .reduce((sum, line) => ({
      gross: sum.gross + line.gross, discount: sum.discount + line.discount, tax: sum.tax + line.tax,
      total: sum.total + line.total,
    }), { gross: BigInt(0), discount: BigInt(0), tax: BigInt(0), total: BigInt(0) });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const items = lines.map(requestLine);
    const partyChanged = !existing || party.id !== (existing.supplierId ?? existing.customerId ?? "");
    const itemsChanged = !originalLines || JSON.stringify(items) !== JSON.stringify(originalLines.map(requestLine));
    const payload = {
      ...(field("number") ? { number: field("number") } : {}),
      date: field("date"),
      ...(partyChanged ? (kind === "purchases" ? { supplierId: party.id } : { customerId: party.id || null }) : {}),
      notes: field("notes") || null,
      ...(itemsChanged ? { items } : {}),
    };
    setPending(true);
    setError("");
    try {
      if (existing) {
        await api.patch(`${url}/${existing.id}`, payload);
        if (active.current) onSaved?.();
      } else {
        const { data } = await api.post<Response<TradeDocument>>(url, payload);
        if (active.current) router.push(`${route}/${data.data.id}`);
      }
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }

  if (!canWriteDocument(business, kind)) return <p role="alert" className="notice error">Your role cannot create this document.</p>;
  return <>
    <SectionHeading title={existing ? "Edit draft" : kind === "purchases" ? "New purchase" : "New sales invoice"}
      description="Drafts leave stock unchanged until posted.">
      {existing && onSaved ? <button type="button" className="secondary" onClick={onSaved}>Cancel</button>
        : <Link className="secondary" href={route}>Cancel</Link>}
    </SectionHeading>
    <form className="catalogue-form" onSubmit={save} aria-busy={pending}>
      <fieldset disabled={pending} className="trade-form-layout">
        <fieldset className="business-card">
          <legend>Document details</legend>
          <div className="business-fields">
            <div className="field-wide"><PartyPicker business={business} kind={kind} value={party.id} label={party.label}
              change={(id, label) => setParty({ id, label })} /></div>
            <label>Date<input name="date" type="date" required defaultValue={existing?.date.slice(0, 10) ?? localDate()} /></label>
            <label>Document number<input name="number" maxLength={80} defaultValue={existing?.number ?? ""}
              placeholder="Assigned automatically" /></label>
            <label className="field-wide">Notes<textarea name="notes" rows={3} maxLength={2000} defaultValue={existing?.notes ?? ""} /></label>
          </div>
        </fieldset>
        {lines.map((line, index) => <LineFields key={line.key} business={business} kind={kind} line={line} index={index}
          update={values => setLines(previous => previous.map(item => item.key === line.key ? { ...item, ...values } : item))}
          remove={lines.length > 1 ? () => setLines(previous => previous.filter(item => item.key !== line.key)) : undefined} />)}
        <div><button type="button" className="secondary" disabled={lines.length >= 100} onClick={() => {
          setLines(previous => [...previous, newLine(nextKey)]); setNextKey(previous => previous + 1);
        }}>Add line</button></div>
        <section className="business-card trade-estimate">
          <h2>Estimated totals</h2>
          <dl className="trade-totals">
            <div><dt>Subtotal</dt><dd>{previewMoney(totals.gross)}</dd></div>
            <div><dt>Discount</dt><dd>{previewMoney(totals.discount)}</dd></div>
            <div><dt>Tax</dt><dd>{previewMoney(totals.tax)}</dd></div>
            <div><dt>Grand total</dt><dd>{previewMoney(totals.total)}</dd></div>
          </dl>
        </section>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div><button className="primary" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button></div>
      </fieldset>
    </form>
  </>;
}
