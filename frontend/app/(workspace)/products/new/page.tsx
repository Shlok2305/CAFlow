"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { ProductEditor } from "@/components/business/catalogue/ProductForm";

export default function Page() {
  return <Tenant>{business => <ProductEditor business={business} />}</Tenant>;
}
