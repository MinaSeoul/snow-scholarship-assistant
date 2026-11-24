import { BadgeCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export function AutoClearedBadge({ className }: { className?: string }) {
  return (
    <span
      title="학생 프로필로 판정한 조건은 모두 충족했어요. 남은 확인할 정보를 확인하면 지원 여부가 정해져요."
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-eligible-line bg-white px-2 py-0.5 text-xs font-bold text-eligible",
        className,
      )}
    >
      <BadgeCheck className="h-3.5 w-3.5 shrink-0" />
      자동 판정 조건 모두 충족
    </span>
  );
}
