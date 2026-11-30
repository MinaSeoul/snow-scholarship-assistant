import { CircleAlert, CircleCheck, CircleDashed, PencilLine } from "lucide-react";
import { REVIEW_STATE_LABELS, type ReviewState } from "@/lib/admin/store";
import { cn } from "@/lib/utils";

const styles: Record<ReviewState, string> = {
  pending: "border-slate-300 bg-slate-50 text-slate-600",
  approved: "border-eligible-line bg-eligible-soft text-eligible",
  changed: "border-brand-line bg-brand-soft text-brand",
  needs_check: "border-check-line bg-check-soft text-check",
};
const icons = { pending: CircleDashed, approved: CircleCheck, changed: PencilLine, needs_check: CircleAlert };

export function ReviewStateBadge({ state, className }: { state: ReviewState; className?: string }) {
  const Icon = icons[state];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold", styles[state], className)}>
      <Icon className="h-3.5 w-3.5" />
      {REVIEW_STATE_LABELS[state]}
    </span>
  );
}
