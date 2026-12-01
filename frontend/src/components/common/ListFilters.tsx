import { Check, ChevronDown, Info } from "lucide-react";
import type { ReactNode } from "react";
import { SOURCE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

export const CATEGORIES = ["성적", "생활", "유학", "근로", "활동", "기타"] as const;
export type Category = (typeof CATEGORIES)[number];

export const FILTER_BUTTON =
  "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300";
export const TAB_OFF = "border-slate-200 bg-white text-ink-sub hover:bg-slate-50";
export const NEUTRAL_ON = "border-slate-500 bg-slate-100 text-ink";
export const NEUTRAL_OFF = "border-slate-300 bg-white text-ink-sub hover:bg-slate-50";
const CATEGORY_ON = "border-purple-400 bg-purple-100 text-purple-700";
const CATEGORY_OFF = "border-purple-200 bg-white text-purple-500 hover:bg-purple-50";

export type SourceFilter = "all" | keyof typeof SOURCE_LABELS;
const SOURCE_OPTIONS: { key: SourceFilter; label: string }[] = [
  { key: "all", label: "교내·교외 전체" },
  { key: "internal", label: "교내 장학" },
  { key: "external", label: "교외 장학" },
];

const DEADLINE_LEGEND = [
  { label: "3일 이내", swatch: "border-urgent-line bg-urgent-soft" },
  { label: "7일 이내", swatch: "border-soon-line bg-soon-soft" },
  { label: "30일 이내", swatch: "border-purple-100 bg-purple-100" },
  { label: "한 달 이상", swatch: "border-purple-100 bg-purple-50" },
  { label: "상시", swatch: "border-rolling-line bg-rolling-soft" },
  { label: "마감", swatch: "border-slate-200 bg-slate-100" },
];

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

function SelectBox({ label, value, active, onChange, children }: {
  label: string;
  value: string;
  active: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="relative shrink-0">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FILTER_BUTTON, "cursor-pointer appearance-none pr-9", active ? NEUTRAL_ON : NEUTRAL_OFF)}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
    </div>
  );
}

export function SourceSelect({ value, onChange }: { value: SourceFilter; onChange: (value: SourceFilter) => void }) {
  return (
    <SelectBox label="교내·교외 필터" value={value} active={value !== "all"} onChange={(v) => onChange(v as SourceFilter)}>
      {SOURCE_OPTIONS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
    </SelectBox>
  );
}

export type SortOrder = "recommended" | "deadline";

export function SortSelect({ value, onChange }: { value: SortOrder; onChange: (value: SortOrder) => void }) {
  return (
    <SelectBox label="장학 공고 정렬" value={value} active={value === "deadline"} onChange={(v) => onChange(v === "deadline" ? "deadline" : "recommended")}>
      <option value="recommended">추천순</option>
      <option value="deadline">마감 임박순</option>
    </SelectBox>
  );
}

export function ExcludeClosedToggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={cn(
      "inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-bold transition-colors",
      checked ? NEUTRAL_ON : NEUTRAL_OFF,
    )}>
      <span className="relative grid h-4 w-4 shrink-0 place-items-center">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="peer h-4 w-4 cursor-pointer appearance-none rounded border-[1.5px] border-slate-500 bg-white checked:border-slate-700 checked:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300"
        />
        <Check aria-hidden strokeWidth={3} className="pointer-events-none absolute h-3 w-3 text-white opacity-0 peer-checked:opacity-100" />
      </span>
      마감 공고 제외
    </label>
  );
}

export function DeadlineLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500" aria-label="마감 색 안내">
      <span className="font-semibold text-slate-600">마감</span>
      {DEADLINE_LEGEND.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("h-3 w-4 rounded-[4px] border", item.swatch)} />
          {item.label}
        </span>
      ))}
    </p>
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

