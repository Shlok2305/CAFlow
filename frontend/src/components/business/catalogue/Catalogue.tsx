"use client";
import Select from "@/components/ui/Select";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import api from "@/lib/api";
import { Badge, ConfirmDialog } from "@/components/ui";
import type { BusinessSummary } from "../BusinessProvider";
import {
  base, canManage, CategoryPicker, combination, currency, Pager, query, requestError, ResourceNotice,
  SectionHeading, showCosts, stock, useResource, type Category, type Product, type Variant,
} from "./client";
import { ProductEditor, VariantForm } from "./ProductForm";

export function Catalogue({ business }: { business: BusinessSummary }) {
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [active, setActive] = useState("true");
  const [page, setPage] = useState(1);
  const url = base(business.id);
  const products = useResource<Product[]>(`${url}/products?${query({ q: search, active, categoryId, page })}`);
  return <>
    <SectionHeading title="Products" description="Search your catalogue and manage product variants.">
      <Link href="/products/categories" className="secondary">Categories</Link>
      {canManage(business) && <Link href="/products/new" className="primary">Add product</Link>}
    </SectionHeading>
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Search products<input maxLength={100} value={search} placeholder="Product name or SKU" onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <CategoryPicker business={business} selected={categoryId} change={id => { setCategoryId(id); setPage(1); }} forFilter />
        <label>Status<Select value={active} onChange={event => { setActive(event.target.value); setPage(1); }}>
          <option value="true">Active</option><option value="false">Archived</option><option value="all">All statuses</option>
        </Select></label>
      </div>
      <ResourceNotice {...products} />
      {!!products.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>Product</th><th>Category</th><th>Variants</th><th>Selling price</th><th>Status</th></tr></thead>
        <tbody>{products.response.data.map(product => <tr key={product.id}>
          <th scope="row"><Link className="text-link" href={`/products/${product.id}`}>{product.name}</Link>
            <small>{product.variants[0]?.sku ?? "—"}{product.variants.length > 1 ? " and more" : ""}</small></th>
          <td>{product.category?.name ?? "Uncategorised"}</td>
          <td>{product.variants.length}</td>
          <td>{currency(product.variants[0]?.sellingPrice)}{product.variants.length > 1 ? " for first variant" : ""}</td>
          <td><Badge tone={product.active ? "success" : "neutral"}>{product.active ? "Active" : "Archived"}</Badge></td>
        </tr>)}</tbody>
      </table></div>}
      {products.response?.data.length === 0 && <div className="catalogue-empty">
        <strong>{!search && !categoryId && active === "true" ? "No active products yet" : "No products match these filters"}</strong>
        <p>{!search && !categoryId && active === "true" ? "Add a product to start tracking variants and stock." : "Try a different search, category or status."}</p>
        {!search && !categoryId && active === "true" && canManage(business) && <Link className="primary" href="/products/new">Add product</Link>}
      </div>}
      <Pager pagination={products.response?.pagination} change={setPage} />
    </section>
  </>;
}

function ProductDetailsBody({ business, product, reload }: {
  business: BusinessSummary; product: Product; reload: () => void;
}) {
  const router = useRouter();
  const [variant, setVariant] = useState<Variant | "new">();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function archive() {
    setPending(true);
    setError("");
    try {
      await api.delete(`${base(business.id)}/products/${product.id}`);
      router.push("/products");
    } catch (error) {
      setError(requestError(error));
    } finally {
      setPending(false);
    }
  }
  const manage = canManage(business) && product.active;
  return <>
    <SectionHeading title={product.name} description={product.description ?? "Product profile and stock by variant."}>
      <Link className="secondary" href="/products">Back to products</Link>
      {manage && <Link className="primary" href={`/products/${product.id}/edit`}>Edit product</Link>}
    </SectionHeading>
    <section className="business-card catalogue-panel">
      <dl className="catalogue-meta">
        <div><dt>Category</dt><dd>{product.category?.name ?? "Uncategorised"}</dd></div>
        <div><dt>Unit</dt><dd>{product.unit}</dd></div>
        <div><dt>Status</dt><dd><Badge tone={product.active ? "success" : "neutral"}>{product.active ? "Active" : "Archived"}</Badge></dd></div>
      </dl>
    </section>
    <section className="business-card catalogue-panel">
      <div className="catalogue-subheading"><h2>Variants</h2>
        {manage && business.businessType === "CLOTHING" && <button className="secondary" onClick={() => setVariant("new")}>Add variant</button>}
      </div>
      <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>SKU</th><th>Variant</th><th>Barcode</th><th>Price</th>{showCosts(business) && <th>Cost</th>}
          <th>In stock</th><th>Threshold</th>{manage && <th>Actions</th>}</tr></thead>
        <tbody>{product.variants.map(row => <tr key={row.id}>
          <th scope="row">{row.sku}</th><td>{combination(row)}</td><td>{row.barcode ?? "—"}</td>
          <td>{currency(row.sellingPrice)}</td>{showCosts(business) && <td>{currency(row.purchaseCost)}</td>}
          <td>{stock(row.currentStock)}</td><td>{stock(row.lowStockThreshold)}</td>
          {manage && <td><button className="shell-button" onClick={() => setVariant(row)}>Edit variant</button></td>}
        </tr>)}</tbody>
      </table></div>
      {variant && <div className="catalogue-inline-form">
        <div className="catalogue-subheading"><h3>{variant === "new" ? "New variant" : `Edit ${variant.sku}`}</h3>
          <button className="shell-button" onClick={() => setVariant(undefined)}>Cancel</button></div>
        <VariantForm key={variant === "new" ? variant : variant.id} business={business} productId={product.id}
          variant={variant === "new" ? undefined : variant} done={() => { setVariant(undefined); reload(); }} />
      </div>}
    </section>
    {manage && <section className="business-card catalogue-panel">
      <div className="catalogue-subheading"><h2>Archive product</h2>
        {!confirm && <button className="secondary" onClick={() => setConfirm(true)}>Archive product</button>}</div>
      <p className="hint">Archived products remain available on historical documents.</p>
      <ConfirmDialog open={confirm} title="Archive product" description={`Archive ${product.name}?`} confirmLabel="Archive product" busy={pending}
        close={() => setConfirm(false)} confirm={() => void archive()} />
      {error && <p role="alert" className="notice error">{error}</p>}
    </section>}
  </>;
}

export function ProductRecord({ business, id, edit }: { business: BusinessSummary; id: string; edit?: boolean }) {
  const resource = useResource<Product>(`${base(business.id)}/products/${id}`);
  if (!resource.response) return <ResourceNotice {...resource} />;
  const product = resource.response.data;
  if (edit && !product.active) return <p role="alert" className="notice error">This product is archived.</p>;
  return edit ? <ProductEditor business={business} product={product} /> :
    <ProductDetailsBody business={business} product={product} reload={resource.reload} />;
}

export function Categories({ business }: { business: BusinessSummary }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("true");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Category | "new">();
  const [archiving, setArchiving] = useState<Category>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const url = `${base(business.id)}/categories`;
  const categories = useResource<Category[]>(`${url}?${query({ q: search, active: status, page })}`);

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    setError("");
    setPending(true);
    try {
      if (editing === "new") await api.post(url, { name });
      else if (editing) await api.patch(`${url}/${editing.id}`, { name });
      setEditing(undefined);
      categories.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }
  async function archive(category: Category) {
    setError("");
    setPending(true);
    try {
      await api.delete(`${url}/${category.id}`);
      setArchiving(undefined);
      if (page > 1 && categories.response?.data.length === 1) setPage(page - 1);
      categories.reload();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }
  return <>
    <SectionHeading title="Categories" description="Organise products into groups.">
      <Link className="secondary" href="/products">Back to products</Link>
      {canManage(business) && <button className="primary" disabled={pending} onClick={() => { setEditing("new"); setArchiving(undefined); setError(""); }}>Add category</button>}
    </SectionHeading>
    {editing && <form key={editing === "new" ? editing : editing.id} className="business-card catalogue-panel" onSubmit={update}>
      <label>Category name<input name="name" maxLength={100} required defaultValue={editing === "new" ? "" : editing.name} /></label>
      <div className="business-actions"><button className="primary" disabled={pending}>{editing === "new" ? "Create category" : "Save category"}</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => { setEditing(undefined); setError(""); }}>Cancel</button></div>
    </form>}
    <ConfirmDialog open={!!archiving} title="Archive category" description={`Archive ${archiving?.name ?? "this category"}?`} confirmLabel="Archive category" busy={pending}
      close={() => { setArchiving(undefined); setError(""); }} confirm={() => { if (archiving) void archive(archiving); }} />
    {error && <p role="alert" className="notice error">{error}</p>}
    <section className="business-card catalogue-panel">
      <div className="catalogue-filters">
        <label>Search categories<input maxLength={100} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Status<Select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="true">Active</option><option value="false">Archived</option><option value="all">All statuses</option>
        </Select></label>
      </div>
      <ResourceNotice {...categories} />
      {!!categories.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
        <thead><tr><th>Category</th><th>Status</th>{canManage(business) && <th>Actions</th>}</tr></thead>
        <tbody>{categories.response.data.map(category => <tr key={category.id}>
          <th scope="row">{category.name}</th><td><Badge tone={category.active ? "success" : "neutral"}>{category.active ? "Active" : "Archived"}</Badge></td>
          {canManage(business) && <td>{category.active && <div className="business-actions">
            <button className="shell-button" disabled={pending} onClick={() => { setEditing(category); setArchiving(undefined); setError(""); }}>Edit</button>
            <button className="shell-button" disabled={pending} onClick={() => { setArchiving(category); setEditing(undefined); setError(""); }}>Archive</button>
          </div>}</td>}
        </tr>)}</tbody>
      </table></div>}
      {categories.response?.data.length === 0 && <p className="catalogue-empty">No categories match these filters.</p>}
      <Pager pagination={categories.response?.pagination} change={setPage} />
    </section>
  </>;
}
