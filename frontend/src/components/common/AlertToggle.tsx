import { Bell, BellRing } from "lucide-react";
import { useStudent } from "@/hooks/useStudent";
import { useApplications } from "@/lib/applications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

export function AlertToggle({ scholarshipId, scholarshipName, className }: { scholarshipId: string; scholarshipName: string; className?: string }) {
  const { studentId } = useStudent();
  const { scrapOf, setAlert } = useScraps(studentId);
  const { applicationOf, update } = useApplications(studentId);
  const application = applicationOf(scholarshipId);
  // 지원을 시작한 공고는 나의 장학금의 마감 알림을 켜고 끈다 (관심 공고에 다시 저장하지 않게).
  // 결과를 입력한 공고(수혜 확정·선발되지 않음)는 마감 알림이 필요 없어 종을 숨긴다
  if (application?.status && application.status !== "applying") return null;
  const applying = application?.status === "applying";
  const on = applying ? application.alert_enabled : (scrapOf(scholarshipId)?.alert_enabled ?? false);
  const toggle = () => (applying ? void update(scholarshipId, { alert_enabled: !on }) : setAlert(scholarshipId, !on));
  const Icon = on ? BellRing : Bell;

  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${scholarshipName} 마감 알림`}
      title={on ? "마감 알림 끄기" : "마감 알림 켜기"}
      onClick={toggle}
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
