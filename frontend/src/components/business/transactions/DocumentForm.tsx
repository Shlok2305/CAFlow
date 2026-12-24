"use client";
import Select from "@/components/ui/Select";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import api from "@/lib/api";
import { Plus, Trash2 } from "lucide-react";
import type { BusinessSummary } from "../BusinessProvider";
import {
  base, combination, Pager, query, requestError, ResourceNotice, SectionHeading, useResource,
  type InventoryRow, type Response,
} from "../catalogue/client";
import type { Contact } from "./Contacts";
import { StateOptions, type GstProfile } from "../compliance/gst";
import {
  canWriteDocument, documentTitle, localDate, previewLine, previewMoney,
  type DocumentKind, type TradeDocument,
} from "./document";

type Line = {
  key: number; variantId: string; variantLabel: string; quantity: string;
  unitPrice: string; discount: string; taxRate: string; taxName: string;
  hsnCode: string; gstRate: string;
};
const newLine = (key: number): Line => ({
  key, variantId: "", variantLabel: "", quantity: "1", unitPrice: "", discount: "", taxRate: "", taxName: "",
  hsnCode: "", gstRate: "",
});
const requestLine = ({ variantId, quantity, unitPrice, discount, taxRate, taxName, hsnCode, gstRate }: Line, gstMode: boolean) => ({
  variantId, quantity, unitPrice, discount: discount || "0",
  ...(gstMode
    ? { ...(hsnCode ? { hsnCode } : {}), ...(gstRate ? { gstRate } : {}) }
    : { ...(taxRate ? { taxRate } : {}), taxName: taxName.trim() || null }),
});

function PartyPicker({ business, kind, value, label, change }: {
  business: BusinessSummary; kind: DocumentKind; value: string; label: string;
  change: (id: string, label: string, gstNumber: string) => void;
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
    <div><label htmlFor={selectId}>{party}</label><Select id={selectId} name={kind === "purchases" ? "supplierId" : "customerId"} value={value}
      required={kind === "purchases"} onChange={event => {
        const contact = contacts.find(item => item.id === event.target.value);
        change(event.target.value, contact?.name ?? "", contact?.gstNumber ?? "");
      }}>
      <option value="">{kind === "purchases" ? "Choose a supplier" : "Walk-in customer"}</option>
      {value && !contacts.some(contact => contact.id === value) && <option value={value}>{label}</option>}
      {contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
    </Select></div>
    <ResourceNotice {...resource} />
    {resource.response?.data.length === 0 && <p className="hint">No matching {contactKind}. <Link className="text-link" href={`/${contactKind}`}>Manage {contactKind}</Link></p>}
    {(resource.response?.pagination?.totalPages ?? 0) > 1 && <Pager pagination={resource.response?.pagination} change={setPage} />}
  </div>;
}

type LineFieldsProps = {
  business: BusinessSummary; kind: DocumentKind; line: Line; index: number;
  update: (values: Partial<Line>) => void; remove?: () => void;
  gstMode: boolean; splitTax: boolean;
  initialVariants: { response?: Response<InventoryRow[]>; pending: boolean; error?: string; reload: () => void };
};
function LineFieldsBody({ business, kind, line, index, update, remove, gstMode, splitTax, initialVariants }: LineFieldsProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const selectId = useId();
  const searchPath = search || page !== 1 ? `${base(business.id)}/inventory?${query({ q: search, page })}` : null;
  const searchVariants = useResource<InventoryRow[]>(searchPath);
  const variants = searchPath ? searchVariants : initialVariants;
  const options = variants.response?.data ?? [];
  const estimate = previewLine(line.quantity, line.unitPrice, line.discount, gstMode ? line.gstRate : line.taxRate, splitTax);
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
        <div><label htmlFor={selectId}>Variant</label><Select id={selectId} name="variantId" required value={line.variantId} onChange={event => {
          const chosen = options.find(option => option.id === event.target.value);
          update({
            variantId: event.target.value,
            variantLabel: chosen ? label(chosen) : "",
            unitPrice: (kind === "purchases" ? chosen?.purchaseCost : chosen?.sellingPrice) ?? "",
            hsnCode: chosen?.product.hsnCode ?? "", gstRate: chosen?.product.gstRate ?? "",
          });
        }}>
          <option value="">Choose a variant</option>
          {line.variantId && !options.some(option => option.id === line.variantId) &&
            <option value={line.variantId}>{line.variantLabel}</option>}
          {options.map(option => <option key={option.id} value={option.id}>{label(option)}</option>)}
        </Select></div>
        <ResourceNotice {...variants} />
        {variants.response?.data.length === 0 && <p className="hint">No matching active variants.</p>}
        {(variants.response?.pagination?.totalPages ?? 0) > 1 && <Pager pagination={variants.response?.pagination} change={setPage} />}
      </div>
      <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required
        value={line.quantity} onChange={event => update({ quantity: event.target.value })} /></label>
      {moneyFields.filter(([key]) => !gstMode || key !== "taxRate").map(([key, title, required]) => <label key={key}>{title}<input name={key} type="number" min="0" step={key === "taxRate" ? "0.0001" : "0.01"}
        max={key === "taxRate" ? 100 : undefined} required={required} value={line[key]}
        onChange={event => update({ [key]: event.target.value })} /></label>)}
      {gstMode ? <>
        <label>HSN code<input value={line.hsnCode} maxLength={8} inputMode="numeric" pattern="[0-9]{4}|[0-9]{6}|[0-9]{8}"
          onChange={event => update({ hsnCode: event.target.value })} /></label>
        <label>GST rate (%)<input type="number" min="0" max="100" step="0.0001" value={line.gstRate}
          onChange={event => update({ gstRate: event.target.value })} /></label>
      </> : <label>Tax label<input name="taxName" maxLength={80} value={line.taxName}
        onChange={event => update({ taxName: event.target.value })} /></label>}
    </div>
    <div className="catalogue-subheading trade-line-total">
      <span>Estimated line total <strong>{previewMoney(estimate.total)}</strong></span>
      {remove && <button type="button" className="secondary" onClick={remove}><Trash2 size={15} aria-hidden="true" /> Remove line {index + 1}</button>}
    </div>
  </fieldset>;
}
const LineFields = memo(LineFieldsBody, (before, after) =>
  before.business.id === after.business.id && before.business.role === after.business.role &&
  before.kind === after.kind && before.line === after.line &&
  before.index === after.index && before.gstMode === after.gstMode && before.splitTax === after.splitTax &&
  !!before.remove === !!after.remove && before.initialVariants.response === after.initialVariants.response &&
  before.initialVariants.pending === after.initialVariants.pending && before.initialVariants.error === after.initialVariants.error);

export function DocumentForm({ business, kind, existing, onSaved }: {
  business: BusinessSummary; kind: DocumentKind; existing?: TradeDocument; onSaved?: () => void;
}) {
  const router = useRouter();
  const originalLines = existing?.items.map((item, index) => ({
    key: index, variantId: item.variantId, variantLabel: `${item.sku} — ${item.productName}`,
    quantity: item.quantity, unitPrice: item.unitPrice, discount: item.discount,
    taxRate: item.taxRate ?? "", taxName: item.taxName ?? "",
    hsnCode: item.hsnCode ?? "", gstRate: item.gstRate ?? "",
  }));
  const active = useRef(false);
  const submitting = useRef(false);
  const [lines, setLines] = useState<Line[]>(() => originalLines ?? [newLine(0)]);
  const [nextKey, setNextKey] = useState(lines.length);
  const [party, setParty] = useState({ id: existing?.supplierId ?? existing?.customerId ?? "", label: existing?.partyName ?? "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const initialVariants = useResource<InventoryRow[]>(`${base(business.id)}/inventory?${query({ page: 1 })}`);
  const profile = useResource<GstProfile>(base(business.id)).response?.data;
  const [gstMode, setGstMode] = useState(!!existing?.gstSnapshot);
  const [placeOfSupplyStateCode, setPlace] = useState(existing?.gstSnapshot?.placeOfSupplyStateCode ?? "");
  const [supplierGstin, setSupplier] = useState(kind === "purchases" ? existing?.gstSnapshot?.supplierGstin ?? "" : "");
  const [recipientGstin, setRecipient] = useState(kind === "sales" ? existing?.gstSnapshot?.recipientGstin ?? "" : "");
  const canCalculate = profile?.gstRegistrationStatus === "REGISTERED" && profile.gstScheme === "REGULAR";
  const previous = existing?.gstSnapshot;
  const registrationChanged = !!previous && canCalculate && (kind === "purchases"
    ? previous.recipientGstin !== profile.gstNumber || previous.placeOfSupplyStateCode !== profile.gstStateCode
    : previous.supplierGstin !== profile.gstNumber || previous.supplierStateCode !== profile.gstStateCode);
  const supplierState = kind === "purchases" ? supplierGstin.slice(0, 2) : profile?.gstStateCode;
  const splitTax = !!placeOfSupplyStateCode && supplierState === placeOfSupplyStateCode;
  useEffect(() => {
    const lifecycle = active;
    lifecycle.current = true;
    return () => { lifecycle.current = false; };
  }, []);
  const route = `/${kind}`;
  const url = `${base(business.id)}${route}`;
  const totals = useMemo(() => lines.map(line => previewLine(line.quantity, line.unitPrice, line.discount,
    gstMode ? line.gstRate : line.taxRate, gstMode && splitTax))
    .reduce((sum, line) => ({
      gross: sum.gross + line.gross, discount: sum.discount + line.discount, tax: sum.tax + line.tax,
      total: sum.total + line.total,
    }), { gross: BigInt(0), discount: BigInt(0), tax: BigInt(0), total: BigInt(0) }), [lines, gstMode, splitTax]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const items = lines.map(line => requestLine(line, gstMode));
    const gst: { placeOfSupplyStateCode: string; supplierGstin?: string; recipientGstin?: string } | null = gstMode ? {
      placeOfSupplyStateCode,
      ...(kind === "purchases" ? { supplierGstin: supplierGstin.trim().toUpperCase() }
        : { recipientGstin: recipientGstin.trim().toUpperCase() || undefined }),
    } : null;
    const gstChanged = !!previous !== gstMode || !!gst && (registrationChanged ||
      gst.placeOfSupplyStateCode !== previous?.placeOfSupplyStateCode ||
      (kind === "purchases" ? gst.supplierGstin !== previous?.supplierGstin :
        (gst.recipientGstin ?? null) !== (previous?.recipientGstin ?? null))
    );
    const partyChanged = !existing || party.id !== (existing.supplierId ?? existing.customerId ?? "");
    const dateChanged = field("date") !== existing?.date.slice(0, 10);
    const itemsChanged = gstChanged || gstMode && (partyChanged || dateChanged) || !originalLines ||
      JSON.stringify(items) !== JSON.stringify(originalLines.map(line => requestLine(line, gstMode)));
    const payload = {
      ...(field("number") ? { number: field("number") } : {}),
      ...(dateChanged ? { date: field("date") } : {}),
      ...(partyChanged ? (kind === "purchases" ? { supplierId: party.id } : { customerId: party.id || null }) : {}),
      notes: field("notes") || null,
      ...(gstChanged || !existing && gstMode ? { gst } : {}),
      ...(itemsChanged ? { items } : {}),
    };
    submitting.current = true;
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
      submitting.current = false;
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
    <form className="catalogue-form" onSubmit={save} aria-busy={pending} aria-describedby={error ? "document-form-error" : undefined}>
      <fieldset disabled={pending} className="trade-form-layout">
        <div className="trade-entry">
        <fieldset className="business-card">
          <legend>Document details</legend>
          <div className="business-fields">
            <div className="field-wide"><PartyPicker business={business} kind={kind} value={party.id} label={party.label}
              change={(id, label, gstNumber) => {
                setParty({ id, label });
                if (kind === "purchases") setSupplier(gstNumber);
                else setRecipient(gstNumber);
              }} /></div>
            <label>Date<input name="date" type="date" required defaultValue={existing?.date.slice(0, 10) ?? localDate()} /></label>
            <label>Document number<input name="number" maxLength={80} defaultValue={existing?.number ?? ""}
              placeholder="Assigned automatically" /></label>
            <label className="field-wide">Notes<textarea name="notes" rows={3} maxLength={2000} defaultValue={existing?.notes ?? ""} /></label>
            <label>Tax calculation<Select value={gstMode ? "gst" : "manual"} onChange={event => setGstMode(event.target.value === "gst")}>
              <option value="manual">Internal / manually recorded tax</option>
              {(canCalculate || gstMode) && <option value="gst">Domestic goods GST</option>}
            </Select></label>
            {gstMode && <>
              <label>Place of supply<Select required value={placeOfSupplyStateCode} onChange={event => setPlace(event.target.value)}><StateOptions /></Select></label>
              {kind === "purchases" ? <label>Supplier GSTIN<input required minLength={15} maxLength={15}
                value={supplierGstin} onChange={event => setSupplier(event.target.value)} /></label>
                : <label>Recipient GSTIN <span>Optional</span><input maxLength={15} value={recipientGstin}
                  onChange={event => setRecipient(event.target.value)} /></label>}
            </>}
            {profile && !canCalculate && <p className="hint field-wide">GST calculation requires a regular GST profile. Configure it in Business settings.</p>}
            {gstMode && registrationChanged && <p className="notice financial-warning field-wide">
              Business GST registration has changed. Review the place of supply and GST details before saving this draft.
            </p>}
          </div>
        </fieldset>
        {lines.map((line, index) => <LineFields key={line.key} business={business} kind={kind} line={line} index={index}
          initialVariants={initialVariants}
          gstMode={gstMode} splitTax={gstMode && splitTax}
          update={values => setLines(previous => previous.map(item => item.key === line.key ? { ...item, ...values } : item))}
          remove={lines.length > 1 ? () => setLines(previous => previous.filter(item => item.key !== line.key)) : undefined} />)}
        <div><button type="button" className="secondary" disabled={lines.length >= 100} onClick={() => {
          setLines(previous => [...previous, newLine(nextKey)]); setNextKey(previous => previous + 1);
        }}><Plus size={16} aria-hidden="true" /> Add line</button></div>
        </div>
        <section className="business-card trade-estimate">
          <h2>Estimated totals</h2>
          <dl className="trade-totals">
            <div><dt>Subtotal</dt><dd>{previewMoney(totals.gross)}</dd></div>
            <div><dt>Discount</dt><dd>{previewMoney(totals.discount)}</dd></div>
            <div><dt>Tax</dt><dd>{previewMoney(totals.tax)}</dd></div>
            <div><dt>Grand total</dt><dd>{previewMoney(totals.total)}</dd></div>
          </dl>
        </section>
        {error && <p id="document-form-error" className="notice error" role="alert">{error}</p>}
        <div><button className="primary" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button></div>
      </fieldset>
    </form>
  </>;
}
