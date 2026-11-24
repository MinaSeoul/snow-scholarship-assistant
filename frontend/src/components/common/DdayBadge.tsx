import { cn } from "@/lib/utils";

export type DeadlineTone = "closed" | "rolling" | "urgent" | "soon" | "normal" | "later";

/** 남은 날에 따라 색을 고른다. 기준은 src/lib/palette.ts의 deadline 설명과 같음 */
export function deadlineTone(label?: string | null, isClosed = false, rolling = false): DeadlineTone {
  if (rolling) return "rolling";
  if (isClosed || label === "마감") return "closed";
  if (label === "D-DAY") return "urgent";
  const days = Number(label?.match(/^D-(\d+)$/)?.[1]);
  if (Number.isNaN(days) || !label) return "normal";
  if (days <= 3) return "urgent";
  if (days <= 7) return "soon";
  if (days <= 30) return "normal";
  return "later";
}

const TONE_STYLES: Record<DeadlineTone, string> = {
  urgent: "border-urgent-solid bg-urgent-solid text-white shadow-[0_2px_6px_rgba(224,104,90,0.2)]",
  soon: "border-soon-line bg-soon-soft text-soon",
  normal: "border-blue-200 bg-blue-50 text-blue-700",
  later: "border-slate-200 bg-white text-blue-600",
  rolling: "border-rolling-line bg-rolling-soft text-rolling",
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
