"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { Documents } from "@/components/business/transactions/Documents";

export default function Page() {
  return <Tenant>{business => <Documents business={business} kind="purchases" />}</Tenant>;
}
