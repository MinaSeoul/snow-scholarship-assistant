import { Bookmark, ClipboardCheck } from "lucide-react";
import { useStudent } from "@/hooks/useStudent";
import { APPLICATION_STATUS_LABELS, useApplications } from "@/lib/applications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

interface ScrapButtonProps {
  scholarshipId: string;
  scholarshipName?: string;
  variant?: "icon" | "label";
  className?: string;
}

export function ScrapButton({ scholarshipId, scholarshipName, variant = "icon", className }: ScrapButtonProps) {
  const { studentId } = useStudent();
  const { isScrapped, toggle } = useScraps(studentId);
  const { applicationOf } = useApplications(studentId);
  const application = applicationOf(scholarshipId);
  const saved = isScrapped(scholarshipId);

  // 지원을 시작한 공고는 관심 공고에서 나의 장학금으로 옮겨 간다 → 책갈피 대신 지원 상태를 보여 준다
  if (application?.status) {
    if (variant === "label") return null; // 상세 화면은 옆의 지원 버튼이 상태를 보여 준다
    const label = `나의 장학금 · ${APPLICATION_STATUS_LABELS[application.status]}`;
    return (
      <span
        role="img"
        aria-label={`${scholarshipName ?? "이 공고"} ${label}`}
        title={label}
        className={cn("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-eligible-line bg-eligible-soft text-eligible", className)}
      >
        <ClipboardCheck className="h-4 w-4" aria-hidden />
      </span>
    );
  }
  const label = saved ? "관심 공고에서 빼기" : "관심 공고에 저장";

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={variant === "icon" ? `${scholarshipName ?? "이 공고"} ${label}` : undefined}
      title={label}
      onClick={() => toggle(scholarshipId)}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 border font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        variant === "icon" ? "h-9 w-9 rounded-full" : "h-8 rounded-lg px-3 text-xs",
        saved ? "border-brand bg-brand-soft text-brand" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-brand",
        className,
      )}
    >
      <Bookmark className={cn("h-4 w-4", saved && "fill-current")} aria-hidden />
      {variant === "label" && (saved ? "관심 공고에 저장됨" : "관심 공고에 저장")}
    </button>
  );
}
