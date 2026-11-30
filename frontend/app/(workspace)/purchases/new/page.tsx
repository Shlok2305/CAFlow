"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { DocumentForm } from "@/components/business/transactions/DocumentForm";

export default function Page() {
  return <Tenant>{business => <DocumentForm business={business} kind="purchases" />}</Tenant>;
}
