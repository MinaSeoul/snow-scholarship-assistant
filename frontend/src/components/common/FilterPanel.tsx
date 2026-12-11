import type { ReactNode } from "react";
import { QueueFilters, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { CategoryTabs, FixedWidthLabel, type Category } from "@/components/common/ListFilters";
import { SearchBox } from "@/components/common/SearchBox";
import { STATUS_CHIP, STATUS_DOT } from "@/lib/calendar";
import { STATUS_LABELS, STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

export type FilterTab<T extends string> = { key: T; label: string; n: number; active?: string; hint?: string };

export const LIST_AREA = "min-h-screen transition-opacity [overflow-anchor:none]";

export function FilterPanel({ tabs, search, filters, category }: {
  tabs?: ReactNode;
  search: { value: string; onSearch: (value: string) => void };
  filters: {
    source: SourceFilter;
    period: PeriodFilter;
    onSource: (value: SourceFilter) => void;
    onPeriod: (value: PeriodFilter) => void;
  };
  category?: { options: Category[]; value: Category | null; onChange: (value: Category | null) => void };
}) {
  return (
    <section aria-label="장학 공고 검색·필터" className="mb-5 overflow-hidden rounded-2xl border border-purple-200 bg-page">
      {tabs}
      <div className="space-y-3 p-4 sm:px-6">
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchBox value={search.value} onSearch={search.onSearch} placeholder="공고명 또는 기관명 검색" label="장학 공고명·기관명 검색" className="h-11 rounded-xl px-4 sm:w-auto sm:min-w-0 sm:flex-1" />
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <QueueFilters {...filters} selectClassName="h-11 min-w-0 rounded-xl font-medium" />
          </div>
        </div>
        {category && (
          <div className="flex items-center gap-3">
            <span className="shrink-0 text-sm text-slate-500" aria-hidden>장학 유형</span>
            <div className="min-w-0 overflow-x-auto">
              <CategoryTabs {...category} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function FilterTabs<T extends string>({ label, tabs, value, onChange }: {
  label: string;
  tabs: FilterTab<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto overflow-y-hidden px-4 sm:gap-3 sm:px-6" role="group" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-pressed={value === tab.key}
          title={tab.hint}
          onClick={() => onChange(tab.key)}
          style={{ marginRight: `${Math.max(0, 2 - String(tab.n).length) * 0.6}em` }}
          className={cn(
            "inline-flex h-14 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-[3px] px-2.5 pt-[3px] text-base transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300",
            value === tab.key ? cn("font-bold", tab.active ?? "border-primary text-primary") : "border-transparent font-medium text-slate-600 hover:text-ink",
          )}
        >
          <FixedWidthLabel>{tab.label}</FixedWidthLabel>
          <span className="ml-1 text-sm tabular-nums">{tab.n}</span>
        </button>
      ))}
    </div>
  );
}

/** 고르면 판정색으로 채워지는 버튼 색 (흰 글씨 대비 4.5:1 이상인 진한 색) */
const STATUS_SELECTED: Record<ScholarshipStatus, string> = {
  eligible: "border-eligible bg-eligible text-white",
  needs_check: "border-check bg-check text-white",
  ineligible: "border-ineligible bg-ineligible text-white",
};

/**
 * 판정 상태 필터: 누르기 전에도 판정색이 있는 버튼 (캘린더 칩과 같은 색, 장학 유형 버튼과 같은 둥글기)
 * 하나만 고른다. 고른 버튼은 판정색으로 채운다.
 */
export function StatusFilterChips<T extends "all" | ScholarshipStatus>({ counts, total, value, onChange }: {
  counts: Record<ScholarshipStatus, number>;
  total: number;
  value: T;
  onChange: (value: T) => void;
}) {
  const chips: { key: "all" | ScholarshipStatus; label: string; n: number }[] = [
    { key: "all", label: "전체", n: total },
    ...STATUS_ORDER.map((s) => ({ key: s, label: STATUS_LABELS[s], n: counts[s] })),
  ];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="판정 상태 필터">
      {chips.map(({ key, label, n }) => {
        const selected = value === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(key as T)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300",
              key === "all"
                ? selected ? "border-primary bg-primary text-white" : "border-purple-200 bg-purple-50 text-primary hover:bg-purple-100"
                : selected ? STATUS_SELECTED[key] : cn(STATUS_CHIP[key], "hover:brightness-95"),
            )}
          >
            {key !== "all" && <span aria-hidden className={cn("h-2 w-2 rounded-full", selected ? "bg-white" : STATUS_DOT[key])} />}
            {label}
            <span className="tabular-nums">{n}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ResultBar({ total, query, hint, children }: { total: number; query?: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <p role="status" className="font-bold text-ink">
        {query ? <>&lsquo;{query}&rsquo; 검색 결과 </> : "장학 공고 "}
        <span className="text-primary">{total}건</span>
        {hint && <span className="ml-2 text-xs font-medium text-slate-500">{hint}</span>}
      </p>
      {children && <div className="ml-auto flex items-center gap-3">{children}</div>}
    </div>
  );
}
