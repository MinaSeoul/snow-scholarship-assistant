import { BellRing, BellOff } from "lucide-react";
import { useStudent } from "@/hooks/useStudent";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

export function AlertToggle({ scholarshipId, rolling = false, className }: { scholarshipId: string; rolling?: boolean; className?: string }) {
  const { studentId } = useStudent();
  const { scrapOf, setAlert } = useScraps(studentId);
  const scrap = scrapOf(scholarshipId);
  if (!scrap) return null;
  const on = scrap.alert_enabled;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setAlert(scholarshipId, !on)}
      title={`${on ? "" : "켜면 "}${rolling ? "마감일이 생기면 7일 전과 1일 전에" : "마감 7일 전과 1일 전에"} 알려 드려요`}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        on ? "border-brand bg-brand-soft text-brand" : "border-slate-200 bg-white text-slate-500 hover:bg-purple-50",
        className,
      )}
    >
      {on ? <BellRing className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
      마감 알림 {on ? "켜짐" : "꺼짐"}
      <span aria-hidden className={cn("relative h-4 w-7 rounded-full transition-colors", on ? "bg-brand" : "bg-purple-300")}>
        <span className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
      </span>
    </button>
  );
}
