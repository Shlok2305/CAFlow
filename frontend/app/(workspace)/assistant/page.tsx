"use client";

import { useBusiness } from "@/components/business/BusinessProvider";
import { AssistantChat } from "@/components/business/assistant/AssistantChat";

export default function AssistantPage() {
  const { active } = useBusiness();
  if (!active) return <p role="status">Loading business…</p>;
  if (active.role === "EMPLOYEE") return <p role="alert">Assistant access requires an owner, admin or accountant role.</p>;
  return <AssistantChat key={active.id} businessId={active.id} />;
}
