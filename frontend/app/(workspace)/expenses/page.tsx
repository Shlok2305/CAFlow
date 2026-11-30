"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { Expenses } from "@/components/business/expenses/Expenses";

export default function Page() {
  return <Tenant>{business => business.role === "EMPLOYEE"
    ? <p role="alert" className="notice error">Your role cannot access expenses.</p>
    : <Expenses business={business} />}</Tenant>;
}
