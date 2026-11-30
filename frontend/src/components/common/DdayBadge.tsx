import { cn } from "@/lib/utils";

export type DeadlineTone = "closed" | "rolling" | "urgent" | "soon" | "normal" | "later" | "unknown";

/**
 * 남은 날에 따라 색을 고른다. 박스를 보라로 채우고, 마감이 가까울수록 진하다.
 * urgent 3일 이내 > soon 7일 이내 > normal 30일 이내 > later 한 달 이상. 상시는 테두리만, 마감은 회색. 글씨는 모두 보라.
 * 기준은 src/lib/palette.ts의 deadline 설명, DESIGN.md "마감 임박도"와 같음
 */
export function deadlineTone(label?: string | null, isClosed = false, rolling = false): DeadlineTone {
  if (rolling) return "rolling";
  if (isClosed || label === "마감") return "closed";
  if (label === "D-DAY") return "urgent";
  const days = Number(label?.match(/^D-(\d+)$/)?.[1]);
  if (Number.isNaN(days) || !label) return "unknown";
  if (days <= 3) return "urgent";
  if (days <= 7) return "soon";
  if (days <= 30) return "normal";
  return "later";
}

const TONE_STYLES: Record<DeadlineTone, string> = {
  urgent: "border-urgent-line bg-urgent-soft text-urgent",
  soon: "border-soon-line bg-soon-soft text-soon",
  normal: "border-purple-100 bg-purple-100 text-purple-700",
  later: "border-purple-100 bg-purple-50 text-purple-600",
  rolling: "border-rolling-line bg-rolling-soft text-rolling",
  unknown: "border-slate-300 bg-white text-ink-sub",
  closed: "border-slate-200 bg-slate-100 text-slate-500",
};

interface DdayBadgeProps {
  label?: string | null;
  deadline?: string | null;
  isClosed?: boolean;
  rolling?: boolean;
  className?: string;
}

export function DdayBadge({ label, deadline, isClosed = false, rolling = false, className }: DdayBadgeProps) {
  const tone = deadlineTone(label, isClosed, rolling);
  const shownLabel = rolling ? "상시" : isClosed ? "마감" : label || "일정 확인";
  return (
    <span
      title={rolling ? "상시 모집" : deadline ? `마감일 ${deadline}` : undefined}
      className={cn(
        "inline-flex min-w-14 items-center justify-center rounded-lg border px-2 py-1 font-display text-sm tabular-nums",
        tone === "urgent" ? "font-bold" : "font-semibold",
        TONE_STYLES[tone],
        className,
      )}
    >
      {shownLabel}
    </span>
  );
}
