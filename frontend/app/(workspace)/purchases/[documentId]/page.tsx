"use client";

import { useParams } from "next/navigation";
import { Tenant } from "@/components/business/catalogue/client";
import { DocumentRecord } from "@/components/business/transactions/Documents";

export default function Page() {
  const { documentId } = useParams<{ documentId: string }>();
  return <Tenant>{business => <DocumentRecord business={business} kind="purchases" id={documentId} />}</Tenant>;
}
