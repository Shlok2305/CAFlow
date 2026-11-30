"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import api from "@/lib/api";
import type { BusinessSummary } from "../BusinessProvider";
import {
  base, CategoryPicker, requestError, SectionHeading, showCosts, canManage,
  type Product, type Response, type Variant,
} from "./client";

function VariantFields({ business, variant, opening }: { business: BusinessSummary; variant?: Variant; opening: boolean }) {
  return <div className="business-fields">
    <label>SKU<input name="sku" maxLength={80} defaultValue={variant?.sku} required /></label>
    <label>Barcode <span>Optional</span><input name="barcode" maxLength={64} defaultValue={variant?.barcode ?? ""} /></label>
    {business.businessType === "CLOTHING" && <>
      <label>Size <span>Optional</span><input name="size" maxLength={50} defaultValue={variant?.size ?? ""} /></label>
      <label>Colour <span>Optional</span><input name="color" maxLength={50} defaultValue={variant?.color ?? ""} /></label>
    </>}
    <label>Selling price<input name="sellingPrice" type="number" min="0" step="0.01" defaultValue={variant?.sellingPrice} required /></label>
    {showCosts(business) && <label>Purchase cost <span>Optional</span>
      <input name="purchaseCost" type="number" min="0" step="0.01" defaultValue={variant?.purchaseCost ?? ""} />
    </label>}
    {opening && <label>Opening stock<input name="openingStock" type="number" min="0" step="0.001" defaultValue="0" /></label>}
    <label>Low-stock threshold<input name="lowStockThreshold" type="number" min="0" step="0.001"
      defaultValue={variant?.lowStockThreshold ?? "0"} /></label>
  </div>;
}

function field(data: FormData, name: string) {
  return String(data.get(name) ?? "").trim();
}

function variantPayload(data: FormData, business: BusinessSummary, opening: boolean) {
  return {
    sku: field(data, "sku"),
    barcode: field(data, "barcode") || null,
    size: field(data, "size") || null,
    color: field(data, "color") || null,
    sellingPrice: field(data, "sellingPrice"),
    lowStockThreshold: field(data, "lowStockThreshold") || "0",
    ...(showCosts(business) && field(data, "purchaseCost") ? { purchaseCost: field(data, "purchaseCost") } : {}),
    ...(opening ? { openingStock: field(data, "openingStock") || "0" } : {}),
  };
}

export function VariantForm({ business, productId, variant, done }: {
  business: BusinessSummary; productId: string; variant?: Variant; done: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    const data = variantPayload(new FormData(event.currentTarget), business, !variant);
    const url = `${base(business.id)}/products/${productId}/variants`;
    try {
      if (variant) await api.patch(`${url}/${variant.id}`, data);
      else await api.post(url, data);
      done();
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }
  return <form onSubmit={submit} aria-busy={pending}>
    <fieldset disabled={pending}><VariantFields business={business} variant={variant} opening={!variant} /></fieldset>
    {error && <p role="alert" className="notice error">{error}</p>}
    <div><button className="primary" disabled={pending}>{pending ? "Saving…" : variant ? "Save variant" : "Create variant"}</button></div>
  </form>;
}

export function ProductEditor({ business, product }: { business: BusinessSummary; product?: Product }) {
  const router = useRouter();
  const [variants, setVariants] = useState([0]);
  const [nextVariant, setNextVariant] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const url = `${base(business.id)}/products`;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      name: field(data, "name"),
      description: field(data, "description") || null,
      categoryId: field(data, "categoryId") || null,
      unit: field(data, "unit"),
      hsnCode: field(data, "hsnCode") || null,
      gstRate: field(data, "gstRate") || null,
    };
    const stockVariants = [...form.querySelectorAll<HTMLFieldSetElement>("[data-variant]")].map(group => {
      const values = new FormData();
      for (const input of group.querySelectorAll("input")) values.set(input.name, input.value);
      return variantPayload(values, business, true);
    });
    setPending(true);
    try {
      if (product) {
        await api.patch(`${url}/${product.id}`, payload);
        router.push(`/products/${product.id}`);
      } else {
        const { data: response } = await api.post<Response<Product>>(url, { ...payload, variants: stockVariants });
        router.push(`/products/${response.data.id}`);
      }
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      setPending(false);
    }
  }
  if (!canManage(business)) return <p role="alert" className="notice error">Your membership is read-only.</p>;
  return <>
    <SectionHeading title={product ? "Edit product" : "Add product"} description="Manage how this item appears in your catalogue.">
      <Link className="secondary" href={product ? `/products/${product.id}` : "/products"}>Cancel</Link>
    </SectionHeading>
    <form className="catalogue-form" onSubmit={submit} aria-busy={pending}>
      <fieldset className="business-card" disabled={pending}>
        <legend>Product details</legend>
        <div className="business-fields">
          <label>Product name<input name="name" required maxLength={150} defaultValue={product?.name} /></label>
          <label>Unit<input name="unit" required maxLength={30} defaultValue={product?.unit ?? "piece"} /></label>
          <CategoryPicker business={business} selected={categoryId} change={setCategoryId} initial={product?.category} />
          <label>HSN code <span>Optional</span><input name="hsnCode" inputMode="numeric" pattern="[0-9]{4}|[0-9]{6}|[0-9]{8}"
            maxLength={8} defaultValue={product?.hsnCode ?? ""} /></label>
          <label>GST rate (%) <span>Optional</span><input name="gstRate" type="number" min="0" max="100"
            step="0.0001" defaultValue={product?.gstRate ?? ""} /></label>
          <label className="field-wide">Description <span>Optional</span><textarea name="description" rows={3}
            maxLength={2000} defaultValue={product?.description ?? ""} /></label>
        </div>
      </fieldset>
      {!product && <>
        {variants.map((id, index) => <fieldset key={id} className="business-card" disabled={pending} data-variant>
          <legend>{business.businessType === "CLOTHING" ? `Variant ${index + 1}` : "Default variant"}</legend>
          <VariantFields business={business} opening />
          {variants.length > 1 && <button type="button" className="shell-button" onClick={() => setVariants(items => items.filter(item => item !== id))}>
            Remove variant {index + 1}
          </button>}
        </fieldset>)}
        {business.businessType === "CLOTHING" && <div><button type="button" className="secondary" disabled={pending || variants.length >= 50} onClick={() => {
          setVariants(items => [...items, nextVariant]);
          setNextVariant(id => id + 1);
        }}>Add another variant</button></div>}
      </>}
      {error && <p role="alert" className="notice error">{error}</p>}
      <div><button className="primary" disabled={pending}>{pending ? "Saving…" : product ? "Save product" : "Create product"}</button></div>
    </form>
  </>;
}
