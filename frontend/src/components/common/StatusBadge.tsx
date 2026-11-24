import { CheckCircle2, CircleAlert, CircleX } from "lucide-react";
import { STATUS_LABELS, type ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

const styles = {
  eligible: "bg-eligible-soft text-eligible border-eligible-line",
  needs_check: "bg-check-soft text-check border-check-line",
  ineligible: "bg-ineligible-soft text-ineligible border-ineligible-line",
};
const icons = { eligible: CheckCircle2, needs_check: CircleAlert, ineligible: CircleX };

export function StatusBadge({ status, className }: { status: ScholarshipStatus; className?: string }) {
  const Icon = icons[status];
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold", styles[status], className)}><Icon className="h-3.5 w-3.5" />{STATUS_LABELS[status]}</span>;
}
