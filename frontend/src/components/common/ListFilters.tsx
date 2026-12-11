import { Bell } from "lucide-react";
import { ConfirmNote } from "@/components/common/ConfirmNote";
import { cn } from "@/lib/utils";

export const CATEGORIES = ["성적", "생활", "유학", "근로", "활동", "기타"] as const;
export type Category = (typeof CATEGORIES)[number];

export function categoriesIn(items: { category: string }[]): Category[] {
  return CATEGORIES.filter((option) => items.some((item) => item.category === option));
}

export function FixedWidthLabel({ children }: { children: string }) {
  return (
    <span className="inline-grid">
      <span aria-hidden className="invisible col-start-1 row-start-1 font-bold">{children}</span>
      <span className="col-start-1 row-start-1 text-center">{children}</span>
    </span>
  );
}

export function CategoryTabs({ options, value, onChange }: {
  options: Category[];
  value: Category | null;
  onChange: (value: Category | null) => void;
}) {
  return (
    <div className="flex gap-1" role="group" aria-label="장학 유형 필터">
      {[null, ...options].map((option) => (
        <button
          key={option ?? "all"}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(
            "h-8 whitespace-nowrap rounded-lg px-3.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300",
            value === option ? "bg-purple-100 font-bold text-primary" : "font-medium text-slate-600 hover:bg-purple-50",
          )}
        >
          <FixedWidthLabel>{option ?? "전체"}</FixedWidthLabel>
        </button>
      ))}
    </div>
  );
}

export function RegularSemesterNote({ studentId }: { studentId: string }) {
  return (
    <ConfirmNote storageKey={`ssa-semester-note:${studentId}`} label="교내장학 안내">
      교내장학은 정규학기(일반 8학기, 약학부 12학기) 내 재학생을 대상으로 해요. 세부 조건 및 예외는 공고 원문을 확인해 주세요.
    </ConfirmNote>
  );
}

export function AlertNote({ studentId }: { studentId: string }) {
  return (
    <ConfirmNote storageKey={`ssa-alert-note:${studentId}`} label="마감 알림 안내" icon={Bell}>
      종을 누르면 마감 7일 전 · 1일 전에 알려 드려요. 상시 공고는 마감일이 생기면 알려 드려요.
    </ConfirmNote>
  );
}
