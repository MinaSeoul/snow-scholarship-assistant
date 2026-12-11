import { useState } from "react";
import { Info } from "lucide-react";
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
            value === option ? "bg-purple-100 font-bold text-primary" : "font-medium text-slate-600 hover:bg-purple-100",
          )}
        >
          <FixedWidthLabel>{option ?? "전체"}</FixedWidthLabel>
        </button>
      ))}
    </div>
  );
}

const semesterNoteKey = (studentId: string) => `ssa-semester-note:${studentId}`;

function readNoteConfirmed(studentId: string): boolean {
  try {
    return localStorage.getItem(semesterNoteKey(studentId)) === "1";
  } catch {
    return false;
  }
}

export function RegularSemesterNote({ studentId }: { studentId: string }) {
  const [confirmed, setConfirmed] = useState(() => readNoteConfirmed(studentId));
  if (confirmed) return null;

  function confirm() {
    setConfirmed(true);
    try {
      localStorage.setItem(semesterNoteKey(studentId), "1");
    } catch {
      return;
    }
  }

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl bg-purple-100/50 py-2 pl-4 pr-2 text-xs leading-5 text-slate-500">
      <p className="text-wrap-ko flex min-w-0 flex-1 items-start gap-2">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        교내장학은 정규학기(일반 8학기, 약학부 12학기) 내 재학생을 대상으로 해요. 세부 조건 및 예외는 공고 원문을 확인해 주세요.
      </p>
      <button
        type="button"
        onClick={confirm}
        aria-label="교내장학 안내 확인"
        className="h-8 shrink-0 rounded-lg px-3 text-xs font-bold text-primary transition-colors hover:bg-purple-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
      >
        확인
      </button>
    </div>
  );
}
