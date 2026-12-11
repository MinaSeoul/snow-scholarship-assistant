import { Bell, BellRing } from "lucide-react";
import { useStudent } from "@/hooks/useStudent";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

export function AlertToggle({ scholarshipId, scholarshipName, className }: { scholarshipId: string; scholarshipName: string; className?: string }) {
  const { studentId } = useStudent();
  const { scrapOf, setAlert } = useScraps(studentId);
  const on = scrapOf(scholarshipId)?.alert_enabled ?? false;
  const Icon = on ? BellRing : Bell;

  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${scholarshipName} 마감 알림`}
      title={on ? "마감 알림 끄기" : "마감 알림 켜기"}
      onClick={() => setAlert(scholarshipId, !on)}
      className={cn(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        on ? "text-brand" : "text-slate-400 hover:text-brand",
        className,
      )}
    >
      <Icon className={cn("h-5 w-5", on && "fill-current")} aria-hidden />
    </button>
  );
}
