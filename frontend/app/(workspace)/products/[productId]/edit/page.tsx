"use client";

import { Tenant } from "@/components/business/catalogue/client";
import { ProductRecord } from "@/components/business/catalogue/Catalogue";
import { useParams } from "next/navigation";

export default function Page() {
  const { productId } = useParams<{ productId: string }>();
  return <Tenant>{business => <ProductRecord business={business} id={productId} edit />}</Tenant>;
}
