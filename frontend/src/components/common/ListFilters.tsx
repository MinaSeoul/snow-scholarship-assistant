import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

export const CATEGORIES = ["성적", "생활", "유학", "근로", "활동", "기타"] as const;
export type Category = (typeof CATEGORIES)[number];

export const FILTER_BUTTON =
  "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300";
export const TAB_OFF = "border-slate-200 bg-white text-ink-sub hover:bg-slate-50";
export const NEUTRAL_OFF = "border-slate-300 bg-white text-ink-sub hover:bg-slate-50";
const CATEGORY_ON = "border-purple-400 bg-purple-100 text-purple-700";
const CATEGORY_OFF = "border-purple-200 bg-white text-purple-500 hover:bg-purple-50";

export function categoriesIn(items: { category: string }[]): Category[] {
  return CATEGORIES.filter((option) => items.some((item) => item.category === option));
}

export function CategoryFilter({ options, value, onChange, className }: {
  options: Category[];
  value: Category | null;
  onChange: (value: Category | null) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex shrink-0 gap-1.5", className)} role="group" aria-label="장학 유형 필터">
      {[null, ...options].map((option) => (
        <button
          key={option ?? "all"}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(FILTER_BUTTON, value === option ? CATEGORY_ON : CATEGORY_OFF)}
        >
          {option ?? "전체 유형"}
        </button>
      ))}
    </div>
  );
}

export function RegularSemesterNote() {
  return (
    <p className="text-wrap-ko mb-3 flex items-start gap-1.5 text-xs leading-5 text-slate-500">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      교내장학은 정규학기(일반 8학기, 약학부 12학기) 안의 재학생이 받을 수 있어요. 장학금 지급에 관한 내규 제2조이고, 예외는 공고 원문을 확인해 주세요.
    </p>
  );
}

