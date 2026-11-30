import type { ReactNode } from "react";
import Workspace from "@/components/business/Workspace";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Workspace>{children}</Workspace>;
}
