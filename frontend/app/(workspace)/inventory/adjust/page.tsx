"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { AdjustStock } from "@/components/business/catalogue/Inventory";

export default function Page() {
  return <Tenant>{business => <AdjustStock business={business} />}</Tenant>;
}
