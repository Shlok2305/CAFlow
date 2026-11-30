"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { Inventory } from "@/components/business/catalogue/Inventory";

export default function Page() {
  return <Tenant>{business => <Inventory business={business} lowOnly />}</Tenant>;
}
