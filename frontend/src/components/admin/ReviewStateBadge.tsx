import { REVIEW_STATE_LABELS, type ReviewState } from "@/lib/admin/store";
import { cn } from "@/lib/utils";

const styles: Record<ReviewState, string> = {
  pending: "border-slate-300 bg-slate-50 text-slate-600",
  approved: "border-eligible-line bg-eligible-soft text-eligible",
  changed: "border-slate-300 bg-slate-50 text-slate-600",
  needs_check: "border-check-line bg-check-soft text-check",
};

export function ReviewStateBadge({ state, className }: { state: ReviewState; className?: string }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold", styles[state], className)}>
      {REVIEW_STATE_LABELS[state]}
    </span>
  );
}
