"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { MovementHistory } from "@/components/business/catalogue/Inventory";

export default function Page() {
  return <Tenant>{business => <MovementHistory business={business} />}</Tenant>;
}
