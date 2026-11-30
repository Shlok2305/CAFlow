"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import api from "@/lib/api";

export type BusinessType = "RETAIL" | "CLOTHING";
export type BusinessRole = "OWNER" | "ADMIN" | "EMPLOYEE" | "ACCOUNTANT";
export type BusinessSummary = { id: string; name: string; businessType: BusinessType; role: BusinessRole };
export type BusinessProfile = Pick<BusinessSummary, "name" | "businessType"> &
  Record<"email" | "phone" | "address" | "gstNumber", string | null>;

export const typeLabels: Record<BusinessType, string> = { RETAIL: "Retail", CLOTHING: "Clothing" };
export const roleLabels: Record<BusinessRole, string> = {
  OWNER: "Owner", ADMIN: "Admin", EMPLOYEE: "Employee", ACCOUNTANT: "Accountant",
};

type Directory = {
  businesses: BusinessSummary[];
  active: BusinessSummary | undefined;
  status: "loading" | "ready" | "error";
  reload: () => void;
  select: (id: string) => void;
  saveSummary: (business: BusinessSummary, activate?: boolean) => void;
};
const BusinessContext = createContext<Directory | null>(null);
const preferenceKey = "caflow-selected-business";

export function BusinessProvider({ children }: { children: ReactNode }) {
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [selected, setSelected] = useState<string>();
  const [status, setStatus] = useState<Directory["status"]>("loading");
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ data: BusinessSummary[] }>("/businesses", { signal: controller.signal, timeout: 10000 })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        let saved: string | null = null;
        try { saved = localStorage.getItem(preferenceKey); } catch { /* Optional preference. */ }
        setBusinesses(data.data);
        setSelected(data.data.find(business => business.id === saved)?.id ?? data.data[0]?.id);
        setStatus("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [request]);

  const remember = useCallback((id: string) => {
    setSelected(id);
    try { localStorage.setItem(preferenceKey, id); } catch { /* Optional preference. */ }
  }, []);

  const active = businesses.find(business => business.id === selected) ?? businesses[0];
  return (
    <BusinessContext.Provider value={{
      businesses, active, status,
      reload: () => { setStatus("loading"); setRequest(previous => previous + 1); },
      select: id => { if (businesses.some(business => business.id === id)) remember(id); },
      saveSummary: (business, activate = false) => {
        setBusinesses(previous => previous.some(item => item.id === business.id)
          ? previous.map(item => item.id === business.id ? business : item)
          : [...previous, business]);
        if (activate) remember(business.id);
      },
    }}>
      {children}
    </BusinessContext.Provider>
  );
}

export function useBusiness() {
  const context = useContext(BusinessContext);
  if (!context) throw new Error("BusinessProvider is missing");
  return context;
}
