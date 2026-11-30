import type { ReactNode } from "react";
import { AdminShell } from "./AdminShell";

export function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell view="admin">{children}</AdminShell>;
}
