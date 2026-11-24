import { ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";

interface CheckItemsBadgeProps {
  count: number;
  className?: string;
}

export function CheckItemsBadge({ count, className }: CheckItemsBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800",
        className,
      )}
    >
      <ListChecks className="h-3.5 w-3.5 shrink-0" />
      확인할 정보 {count}개
    </span>
  );
}
