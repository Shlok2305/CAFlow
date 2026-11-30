"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { GstReport } from "@/components/business/compliance/GstReport";

export default function Page() {
  return <Tenant>{business => business.role === "EMPLOYEE"
    ? <p className="notice error" role="alert">Your role cannot access compliance reports.</p>
    : <GstReport business={business} />}</Tenant>;
}
