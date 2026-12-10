import { LockKeyhole, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ProfileSectionVariant } from "./ProfileSection";

/** 항목 출처: portal = 학교 포털에서 불러온 정보(읽기 전용), ssa = SSA에서 직접 입력 */
export type FieldSource = "portal" | "ssa";

const SOURCE_TITLES: Record<FieldSource, string> = {
  portal: "학교 포털에서 불러온 정보예요",
  ssa: "SSA에서 직접 입력해요",
};

interface ProfileFieldProps {
  label: string;
  value: string;
  variant: ProfileSectionVariant;
  className?: string;
  muted?: boolean;
  /** 주면 라벨 옆에 출처 표시 (내 프로필 화면) */
  source?: FieldSource;
}

export function ProfileField({ label, value, variant, className, muted = false, source }: ProfileFieldProps) {
  const missing = value === "미입력";
  return (
    <div className={className}>
      <dt className={cn("flex items-center gap-1 text-slate-400", variant === "compact" ? "text-[11px]" : "text-xs")}>
        {label}
        {source && (
          <span title={SOURCE_TITLES[source]} className="inline-flex">
            {source === "portal" ? (
              <LockKeyhole aria-hidden className="h-3 w-3 shrink-0 text-slate-400" />
            ) : (
              <PenLine aria-hidden className="h-3 w-3 shrink-0 text-primary" />
            )}
            <span className="sr-only">({SOURCE_TITLES[source]})</span>
          </span>
        )}
      </dt>
      <dd className={cn("mt-1 font-bold", variant === "compact" ? "text-xs" : "text-sm", missing ? "text-check" : muted ? "text-slate-500" : "text-slate-800")}>
        {value}
      </dd>
    </div>
  );
}
