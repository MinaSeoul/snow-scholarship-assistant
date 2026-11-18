import { cn } from "@/lib/utils";
import type { ProfileSectionVariant } from "./ProfileSection";

interface ProfileFieldProps {
  label: string;
  value: string;
  variant: ProfileSectionVariant;
  className?: string;
  muted?: boolean;
}

export function ProfileField({ label, value, variant, className, muted = false }: ProfileFieldProps) {
  const missing = value === "미입력";
  return (
    <div className={className}>
      <dt className={cn("text-slate-400", variant === "compact" ? "text-[11px]" : "text-xs")}>{label}</dt>
      <dd className={cn("mt-1 font-bold", variant === "compact" ? "text-xs" : "text-sm", missing ? "text-amber-600" : muted ? "text-slate-500" : "text-slate-800")}>
        {value}
      </dd>
    </div>
  );
}
