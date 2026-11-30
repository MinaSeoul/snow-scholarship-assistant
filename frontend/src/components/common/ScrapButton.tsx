import { Bookmark } from "lucide-react";
import { useStudent } from "@/hooks/useStudent";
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
  const saved = isScrapped(scholarshipId);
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
