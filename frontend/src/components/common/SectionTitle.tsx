import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SECTION_TITLE = "font-display text-base font-bold tracking-[-0.01em] text-ink";

export function Count({ children }: { children: ReactNode }) {
  return <span className="font-bold tabular-nums text-primary">{children}</span>;
}

export function SectionTitle({ id, count, unit = "건", className, children }: {
  id?: string;
  count?: number;
  unit?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <h2 id={id} className={cn(SECTION_TITLE, className)}>
      {children}
      {count !== undefined && <> <Count>{count}{unit}</Count></>}
    </h2>
  );
}
