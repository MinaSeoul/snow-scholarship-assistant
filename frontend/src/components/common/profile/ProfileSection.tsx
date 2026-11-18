import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type ProfileSectionVariant = "full" | "compact";

interface ProfileSectionProps {
  number: number;
  title: string;
  icon: LucideIcon;
  variant: ProfileSectionVariant;
  children: ReactNode;
}

export function ProfileSection({ number, title, icon: Icon, variant, children }: ProfileSectionProps) {
  return (
    <section className="surface overflow-hidden">
      <div className={cn("flex items-center gap-3 border-b bg-slate-50/70", variant === "compact" ? "px-4 py-3" : "px-5 py-4")}>
        <span className={cn("grid place-items-center rounded-lg bg-primary font-extrabold text-white", variant === "compact" ? "h-6 w-6 text-[11px]" : "h-7 w-7 text-xs")}>
          {number}
        </span>
        <Icon className="h-4 w-4 text-primary" />
        <h2 className={cn("font-extrabold", variant === "compact" && "text-sm")}>{title}</h2>
      </div>
      <dl className={cn("grid", variant === "compact" ? "grid-cols-2 gap-x-4 gap-y-4 p-4" : "gap-x-6 gap-y-5 p-5 sm:grid-cols-2 lg:grid-cols-3")}>
        {children}
      </dl>
    </section>
  );
}
