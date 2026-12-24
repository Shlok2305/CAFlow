"use client";
import Select from "@/components/ui/Select";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { isAxiosError } from "axios";
import api from "@/lib/api";
import { useBusiness, type BusinessSummary } from "../BusinessProvider";
import { Skeleton } from "@/components/ui";

export type Category = { id: string; name: string; active: boolean };
export type Variant = {
  id: string; sku: string; size: string | null; color: string | null; barcode: string | null;
  purchaseCost?: string | null; sellingPrice: string; currentStock: string; lowStockThreshold: string;
  averageUnitCost?: string | null;
};
export type Product = {
  id: string; name: string; description: string | null; categoryId: string | null;
  category: { id: string; name: string } | null; unit: string; active: boolean; variants: Variant[];
  hsnCode?: string | null; gstRate?: string | null;
};
export type InventoryRow = Variant & { product: Pick<Product, "id" | "name" | "unit" | "categoryId" | "active" | "hsnCode" | "gstRate"> };
export type Summary = { productCount: number; variantCount: number; totalStock: string; lowStockCount: number };
export type Movement = {
  id: string; variantId: string; type: string; quantity: string; balanceAfter: string;
  reason: string; createdAt: string; createdBy: { id: string; name: string } | null;
  variant: { id: string; sku: string; product: { id: string; name: string } };
};
export type Pagination = { page: number; pageSize: number; total: number; totalPages: number };
export type Response<T> = { data: T; pagination?: Pagination };
type Result<T, Meta> = { key: string; response?: Response<T> & Meta; error?: string };

export const canManage = (business: BusinessSummary) => business.role !== "ACCOUNTANT";
export const showCosts = (business: BusinessSummary) => business.role !== "EMPLOYEE";
export const base = (id: string) => `/businesses/${id}`;
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
export const currency = (value: string | null | undefined) => value == null ? "—" : inr.format(Number(value));
export const stock = (value: string | number) => String(value).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
export const combination = (variant: Variant) => [variant.size, variant.color].filter(Boolean).join(" / ") || "Default";
export const query = (params: Record<string, string | number>) => new URLSearchParams(
  Object.entries(params).filter(([, value]) => value !== "").map(([key, value]) => [key, String(value)])
).toString();

export function requestError(error: unknown) {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 400) return error.response?.data.errors?.[0]?.message ?? "Check the details and try again.";
    if (status === 401) return "Sign in again to continue.";
    if (status === 403) return "You don’t have permission for this action.";
    if (status === 404) return "This record is unavailable in the selected business.";
    if (status === 409) return error.response?.data.message ?? "The change conflicts with an existing record.";
    if (!error.response) return "Connection interrupted. Check your network and retry.";
  }
  return "We couldn’t complete the request. Try again.";
}

function searchChangedOnly(previous: string | null, current: string) {
  if (!previous) return false;
  const before = new URL(previous, "http://caflow.local");
  const after = new URL(current, "http://caflow.local");
  const changed = before.searchParams.get("q") !== after.searchParams.get("q");
  before.searchParams.delete("q"); after.searchParams.delete("q");
  return changed && before.pathname === after.pathname && before.search === after.search;
}

export function useResource<T, Meta = object>(path: string | null) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result<T, Meta>>();
  const previousPath = useRef<string | null>(null);
  const key = `${path}:${version}`;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const delay = searchChangedOnly(previousPath.current, path) ? 250 : 0;
    previousPath.current = path;
    const timer = window.setTimeout(() => {
      void api.get<Response<T> & Meta>(path, { signal: controller.signal, timeout: 10000 })
        .then(({ data }) => { if (!controller.signal.aborted) setResult({ key, response: data }); })
        .catch((error: unknown) => { if (!controller.signal.aborted) setResult({ key, error: requestError(error) }); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [path, key]);
  const current = result?.key === key ? result : undefined;
  return { response: current?.response, error: current?.error, pending: !!path && !current, reload: () => setVersion(count => count + 1) };
}

export function Tenant({ children }: { children: (business: BusinessSummary) => ReactNode }) {
  const { active } = useBusiness();
  return active ? <TenantContent key={active.id} business={active}>{children}</TenantContent> : null;
}
function TenantContent({ business, children }: {
  business: BusinessSummary; children: (business: BusinessSummary) => ReactNode;
}) {
  return children(business);
}

export function ResourceNotice({ pending, error, reload }: { pending: boolean; error?: string; reload: () => void }) {
  if (pending) return <div role="status" aria-label="Loading records" className="resource-loading">
    <Skeleton /><Skeleton /><Skeleton />
  </div>;
  if (error) return <div role="alert" className="catalogue-empty">
    <p>{error}</p><button type="button" className="shell-button" onClick={reload}>Retry</button>
  </div>;
  return null;
}

export function Pager({ pagination, change }: { pagination?: Pagination; change: (page: number) => void }) {
  if (!pagination) return null;
  const { page, totalPages, total } = pagination;
  return <div className="catalogue-pager">
    <span>{total} {total === 1 ? "result" : "results"} · Page {page} of {Math.max(1, totalPages)}</span>
    <div className="business-actions">
      <button type="button" className="shell-button" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
      <button type="button" className="shell-button" disabled={page >= totalPages} onClick={() => change(page + 1)}>Next</button>
    </div>
  </div>;
}

export function SectionHeading({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <header className="catalogue-heading">
    <div><h1>{title}</h1><p className="business-lede">{description}</p></div>
    {children && <div className="business-actions">{children}</div>}
  </header>;
}

export function CategoryPicker({ business, selected, change, initial, forFilter }: {
  business: BusinessSummary; selected: string; change: (id: string) => void;
  initial?: { id: string; name: string } | null; forFilter?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [remembered, setRemembered] = useState(initial);
  const categories = useResource<Category[]>(`${base(business.id)}/categories?${query({
    active: forFilter ? "all" : "true", q: search, page,
  })}`);
  const available = categories.response?.data ?? [];
  const current = remembered?.id === selected ? remembered : undefined;
  return <div className="category-picker">
    <label>Category<Select name="categoryId" value={selected} onChange={event => {
      const id = event.target.value;
      setRemembered(available.find(category => category.id === id) ?? current);
      change(id);
    }}>
      <option value="">{forFilter ? "All categories" : "Uncategorised"}</option>
      {current && !available.some(category => category.id === current.id) &&
        <option value={current.id}>{current.name}</option>}
      {available.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
    </Select></label>
    <details>
      <summary>Find a category</summary>
      <label>Filter category options<input maxLength={100} value={search} onChange={event => {
        setSearch(event.target.value);
        setPage(1);
      }} /></label>
      {categories.response?.data.length === 0 && <small>No matching categories.</small>}
      <Pager pagination={categories.response?.pagination} change={setPage} />
    </details>
    <ResourceNotice {...categories} />
  </div>;
}
