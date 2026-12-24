"use client";
import Select from "@/components/ui/Select";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import api from "@/lib/api";
import type { BusinessSummary } from "../BusinessProvider";
import {
  base, canManage, CategoryPicker, combination, currency, Pager, query, requestError, ResourceNotice,
  SectionHeading, showCosts, stock, useResource, type InventoryRow,
  type Movement, type Response, type Summary,
} from "./client";

const movementLabels: Record<string, string> = {
  OPENING: "Opening stock", OPENING_STOCK: "Opening stock", STOCK_IN: "Stock in", STOCK_OUT: "Stock out",
  ADJUSTMENT: "Adjustment", PURCHASE: "Purchase", SALE: "Sale",
  PURCHASE_RETURN: "Purchase return", SALE_RETURN: "Sale return",
};
const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function InventorySummary({ business }: { business: BusinessSummary }) {
  const result = useResource<Summary>(`${base(business.id)}/inventory/summary`);
  if (!result.response) return <ResourceNotice {...result} />;
  const data = result.response.data;
  return <div className="catalogue-metrics">
    <Link href="/products" className="business-card"><span>Active products</span><strong>{data.productCount}</strong></Link>
    <Link href="/inventory" className="business-card"><span>Stock quantity across variants</span><strong>{stock(data.totalStock)}</strong><small>{data.variantCount} active variants · may include mixed units</small></Link>
    <Link href="/inventory/low-stock" className={`business-card${data.lowStockCount ? " metric-alert" : ""}`}><span>Low-stock variants</span><strong>{data.lowStockCount}</strong></Link>
  </div>;
}

export function Inventory({ business, lowOnly = false }: { business: BusinessSummary; lowOnly?: boolean }) {
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [lowStock, setLowStock] = useState(lowOnly ? "true" : "");
  const [page, setPage] = useState(1);
  const url = base(business.id);
  const quantities = useResource<InventoryRow[]>(`${url}/inventory?${query({ q: search, categoryId, lowStock, page })}`);
  return <>
    <SectionHeading title="Inventory" description="Review on-hand quantities and replenishment thresholds.">
      <Link href="/inventory/movements" className="secondary">Movement history</Link>
      {canManage(business) && <Link className="primary" href="/inventory/adjust">Adjust stock</Link>}
    </SectionHeading>
    <InventorySummary business={business} />
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Search inventory<input maxLength={100} value={search} placeholder="Product name or SKU"
          onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <CategoryPicker business={business} selected={categoryId} change={id => { setCategoryId(id); setPage(1); }} forFilter />
        <label>Stock status<Select value={lowStock} onChange={event => { setLowStock(event.target.value); setPage(1); }}>
          <option value="">All stock</option><option value="true">Low stock</option>
        </Select></label>
      </div>
      <ResourceNotice {...quantities} />
      {!!quantities.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>Product</th><th>SKU / variant</th><th>On hand</th><th>Threshold</th>
          <th>Price</th>{showCosts(business) && <th>Average cost</th>}</tr></thead>
        <tbody>{quantities.response.data.map(row => {
          const low = Number(row.currentStock) <= Number(row.lowStockThreshold);
          return <tr key={row.id}>
            <th scope="row"><Link className="text-link" href={`/products/${row.product.id}`}>{row.product.name}</Link></th>
            <td>{row.sku}<small>{combination(row)}</small></td>
            <td>{stock(row.currentStock)} {row.product.unit}{low && <small className="catalogue-warning">Low stock</small>}</td>
            <td>{stock(row.lowStockThreshold)}</td><td>{currency(row.sellingPrice)}</td>
            {showCosts(business) && <td>{row.averageUnitCost == null && Number(row.currentStock) > 0
              ? "Unknown" : currency(row.averageUnitCost)}</td>}
          </tr>;
        })}</tbody>
      </table></div>}
      {quantities.response?.data.length === 0 && <p className="catalogue-empty">No variants match these filters.</p>}
      <Pager pagination={quantities.response?.pagination} change={setPage} />
    </section>
  </>;
}

export function AdjustStock({ business }: { business: BusinessSummary }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [variant, setVariant] = useState<InventoryRow>();
  const [type, setType] = useState("STOCK_IN");
  const [quantity, setQuantity] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [recorded, setRecorded] = useState<Movement>();
  const url = base(business.id);
  const rows = useResource<InventoryRow[]>(`${url}/inventory?${query({ q: search, page })}`);
  const options = rows.response?.data ?? [];
  const showUnitCost = showCosts(business) && type !== "STOCK_OUT"
    && (type === "STOCK_IN" || Number(quantity) > 0);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!variant) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const unitCost = String(data.get("unitCost") ?? "").trim();
    const reason = String(data.get("reason") ?? "").trim();
    setPending(true);
    setError("");
    setRecorded(undefined);
    try {
      const { data: response } = await api.post<Response<Movement>>(`${url}/inventory/movements`, {
        variantId: variant.id, type, quantity, reason, unitCost: unitCost || undefined,
      });
      setRecorded(response.data);
      setVariant({ ...variant, currentStock: response.data.balanceAfter });
      form.reset();
      setQuantity("");
      rows.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }
  if (!canManage(business)) return <p role="alert" className="notice error">Your membership is read-only.</p>;
  return <>
    <SectionHeading title="Adjust stock" description="Record an increase, decrease or stock correction.">
      <Link href="/inventory" className="secondary">Back to inventory</Link>
    </SectionHeading>
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters"><label>Find a variant<input maxLength={100} value={search} disabled={pending} placeholder="Product name or SKU"
        onChange={event => { setSearch(event.target.value); setPage(1); }} /></label></div>
      <ResourceNotice {...rows} />
      <Pager pagination={rows.response?.pagination} change={setPage} />
      {rows.response?.data.length === 0 && <p className="catalogue-empty">No matching variants. Add a product or change the search.</p>}
      <form className="catalogue-inline-form" onSubmit={submit} aria-busy={pending}>
        <fieldset className="business-fields" disabled={pending}>
          <label>Variant<Select name="variant" required value={variant?.id ?? ""} onChange={event => {
            setVariant(options.find(item => item.id === event.target.value));
            setRecorded(undefined);
          }}>
            <option value="">Choose a variant</option>
            {variant && !options.some(row => row.id === variant.id) && <option value={variant.id}>{variant.sku} — {variant.product.name}</option>}
            {options.map(row => <option key={row.id} value={row.id}>{row.sku} — {row.product.name}</option>)}
          </Select>{variant && <small className="hint">On hand {stock(variant.currentStock)} {variant.product.unit}</small>}</label>
          <label>Movement type<Select name="type" value={type} onChange={event => setType(event.target.value)}>
            <option value="STOCK_IN">Stock in</option><option value="STOCK_OUT">Stock out</option>
            <option value="ADJUSTMENT">Adjustment</option>
          </Select></label>
          <label>Quantity<input name="quantity" type="number" required step="0.001" min={type === "ADJUSTMENT" ? undefined : "0.001"}
            value={quantity} onChange={event => setQuantity(event.target.value)} />
            {type === "ADJUSTMENT" && <small className="hint">Use a positive number to add or a negative number to remove stock.</small>}</label>
          {showUnitCost && <label>Incoming unit cost (INR)<input name="unitCost" inputMode="decimal" pattern="[0-9]{1,12}(\.[0-9]{1,2})?" />
            <small className="hint">Optional. Leaving this blank uses the existing average when available.</small></label>}
          <label className="field-wide">Reason<textarea name="reason" required rows={3} maxLength={500} /></label>
        </fieldset>
        {error && <p role="alert" className="notice error">{error}</p>}
        {recorded && <p role="status" className="notice success">Stock movement recorded. New balance {stock(recorded.balanceAfter)}.</p>}
        <div><button className="primary" disabled={pending}>{pending ? "Recording…" : "Record movement"}</button></div>
      </form>
    </section>
  </>;
}

export function MovementHistory({ business }: { business: BusinessSummary }) {
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [variantId, setVariantId] = useState("");
  const [variantSearch, setVariantSearch] = useState("");
  const [variantPage, setVariantPage] = useState(1);
  const url = base(business.id);
  const variants = useResource<InventoryRow[]>(`${url}/inventory?${query({ q: variantSearch, page: variantPage, active: "all" })}`);
  const movements = useResource<Movement[]>(`${url}/inventory/movements?${query({ type, variantId, page })}`);
  return <>
    <SectionHeading title="Stock movement history" description="Review stock changes, balances and the people who recorded them.">
      <Link href="/inventory" className="secondary">Back to inventory</Link>
      {canManage(business) && <Link className="primary" href="/inventory/adjust">Adjust stock</Link>}
    </SectionHeading>
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Find a variant<input maxLength={100} value={variantSearch} placeholder="Product name or SKU"
          onChange={event => { setVariantId(""); setVariantSearch(event.target.value); setVariantPage(1); setPage(1); }} /></label>
        <label>Variant<Select value={variantId} onChange={event => { setVariantId(event.target.value); setPage(1); }}>
          <option value="">All variants</option>
          {variants.response?.data.map(row => <option key={row.id} value={row.id}>{row.sku} — {row.product.name}</option>)}
        </Select></label>
        <label>Movement type<Select value={type} onChange={event => { setType(event.target.value); setPage(1); }}>
          <option value="">All movements</option>
          {["OPENING", "STOCK_IN", "STOCK_OUT", "ADJUSTMENT"].map(value =>
            <option key={value} value={value}>{movementLabels[value]}</option>)}
        </Select></label>
      </div>
      {variants.error && <ResourceNotice {...variants} />}
      {(variants.response?.pagination?.totalPages ?? 0) > 1 &&
        <Pager pagination={variants.response?.pagination} change={page => { setVariantId(""); setVariantPage(page); setPage(1); }} />}
      <ResourceNotice {...movements} />
      {!!movements.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>When</th><th>Product / SKU</th><th>Movement</th><th>Quantity</th><th>Balance</th><th>Reason</th><th>Recorded by</th></tr></thead>
        <tbody>{movements.response.data.map(row => <tr key={row.id}>
          <td>{date.format(new Date(row.createdAt))}</td>
          <th scope="row"><Link className="text-link" href={`/products/${row.variant.product.id}`}>{row.variant.product.name}</Link><small>{row.variant.sku}</small></th>
          <td>{movementLabels[row.type] ?? row.type}</td><td>{Number(row.quantity) > 0 ? "+" : ""}{stock(row.quantity)}</td>
          <td>{stock(row.balanceAfter)}</td><td>{row.reason}</td><td>{row.createdBy?.name ?? "—"}</td>
        </tr>)}</tbody>
      </table></div>}
      {movements.response?.data.length === 0 && <p className="catalogue-empty">No movements match these filters.</p>}
      <Pager pagination={movements.response?.pagination} change={setPage} />
    </section>
  </>;
}
