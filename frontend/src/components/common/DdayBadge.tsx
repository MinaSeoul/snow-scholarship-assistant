import { cn } from "@/lib/utils";

interface DdayBadgeProps {
  label?: string | null;
  deadline?: string | null;
  isClosed?: boolean;
  className?: string;
}

export function DdayBadge({ label, deadline, isClosed = false, className }: DdayBadgeProps) {
  const shownLabel = isClosed ? "마감" : label || "일정 확인";
  return (
    <span title={deadline ? `마감일 ${deadline}` : undefined} className={cn("inline-flex min-w-14 items-center justify-center rounded-lg border px-2 py-1 text-xs font-extrabold", isClosed ? "border-slate-200 bg-slate-100 text-slate-500" : "border-blue-200 bg-blue-50 text-blue-700", className)}>
      {shownLabel}
    </span>
  );
}
