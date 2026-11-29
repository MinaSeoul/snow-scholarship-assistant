import { UserCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export function SelfConfirmedBadge({ className }: { className?: string }) {
  return (
    <span
      title="확인할 정보를 모두 본인이 확인했어요. 시스템 판정은 '확인 필요' 그대로이니 지원 전에 공고 원문으로 한 번 더 확인해 주세요."
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-eligible-line bg-eligible-soft px-2 py-0.5 text-xs font-bold text-eligible",
        className,
      )}
    >
      <UserCheck className="h-3.5 w-3.5 shrink-0" />
      본인 확인 기준 지원 가능
    </span>
  );
}
