import { LockKeyhole } from "lucide-react";
import { useContext } from "react";
import { cn } from "@/lib/utils";
import { SectionDraftContext } from "./ProfileEditContext";
import type { ProfileSectionVariant } from "./ProfileSection";
import { SsaControl, type SsaFieldName } from "./ssaFields";

/** 항목 출처: portal = 학교 포털에서 불러온 정보(읽기 전용), ssa = SSA에서 직접 입력 */
export type FieldSource = "portal" | "ssa";

const PORTAL_TITLE = "학교 포털에서 불러온 정보예요";

interface ProfileFieldProps {
  label: string;
  value: string;
  variant: ProfileSectionVariant;
  className?: string;
  muted?: boolean;
  /** 주면 라벨 옆에 출처 표시 (내 프로필 화면) */
  source?: FieldSource;
  name?: SsaFieldName;
}

export function ProfileField({ label, value, variant, className, muted = false, source, name }: ProfileFieldProps) {
  const section = useContext(SectionDraftContext);
  const missing = value === "미입력";
  return (
    <div className={className}>
      <dt className={cn("flex items-center gap-1 font-medium text-slate-500", variant === "compact" ? "text-[11px]" : "text-sm")}>
        {label}
        {source === "portal" && (
          <span title={PORTAL_TITLE} className="inline-flex">
            <LockKeyhole aria-hidden className="h-3 w-3 shrink-0 text-slate-400" />
            <span className="sr-only">({PORTAL_TITLE})</span>
          </span>
        )}
      </dt>
      {section && name && source === "ssa" ? (
        <dd className="mt-1"><SsaControl name={name} label={label} draft={section.draft} set={section.set} /></dd>
      ) : (
        <dd className={cn("mt-0.5 font-semibold", variant === "compact" ? "text-xs" : "text-sm leading-6", missing ? "text-check" : muted ? "text-slate-500" : "text-ink-sub")}>
          {value}
        </dd>
      )}
    </div>
  );
}
