import { CheckCircle2, CircleAlert, CircleX } from "lucide-react";
import { STATUS_LABELS, type ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

const styles = {
  eligible: "bg-emerald-50 text-emerald-700 border-emerald-200",
  needs_check: "bg-amber-50 text-amber-700 border-amber-200",
  ineligible: "bg-rose-50 text-rose-700 border-rose-200",
};
const icons = { eligible: CheckCircle2, needs_check: CircleAlert, ineligible: CircleX };

export function StatusBadge({ status, className }: { status: ScholarshipStatus; className?: string }) {
  const Icon = icons[status];
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold", styles[status], className)}><Icon className="h-3.5 w-3.5" />{STATUS_LABELS[status]}</span>;
}
