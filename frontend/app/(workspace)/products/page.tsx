"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { Catalogue } from "@/components/business/catalogue/Catalogue";

export default function Page() {
  return <Tenant>{business => <Catalogue business={business} />}</Tenant>;
}
