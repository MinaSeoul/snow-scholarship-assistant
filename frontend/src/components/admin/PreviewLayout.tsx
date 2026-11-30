import type { ReactNode } from "react";
import { AdminShell } from "./AdminShell";

export function PreviewLayout({ children }: { children: ReactNode }) {
  return <AdminShell view="student">{children}</AdminShell>;
}
