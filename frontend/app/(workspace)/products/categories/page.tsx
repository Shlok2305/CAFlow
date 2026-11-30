"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { Categories } from "@/components/business/catalogue/Catalogue";

export default function Page() {
  return <Tenant>{business => <Categories business={business} />}</Tenant>;
}
