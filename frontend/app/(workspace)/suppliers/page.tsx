"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { Contacts } from "@/components/business/transactions/Contacts";

export default function Page() {
  return <Tenant>{business => <Contacts business={business} kind="suppliers" />}</Tenant>;
}
