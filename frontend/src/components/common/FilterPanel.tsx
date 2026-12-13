import { Count, SECTION_TITLE } from "@/components/common/SectionTitle";
import type { ReactNode } from "react";
import { QueueFilters, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { CategoryTabs, FixedWidthLabel, type Category } from "@/components/common/ListFilters";
import { SearchBox } from "@/components/common/SearchBox";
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
    <div className="overflow-x-auto overflow-y-hidden px-4 sm:px-6">
    {/* 가장 긴 탭 기준으로 모든 탭 너비를 같게: 열이 max-content 중 최댓값으로 균등 분배된다 */}
    <div className="grid w-max grid-flow-col auto-cols-fr sm:gap-1" role="group" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-pressed={value === tab.key}
          title={tab.hint}
          onClick={() => onChange(tab.key)}
          className={cn(
            "inline-flex h-14 min-w-[6.5rem] items-center justify-center gap-1.5 whitespace-nowrap px-3 border-b-[3px] pt-[3px] text-base transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300",
            value === tab.key ? cn("font-bold", tab.active ?? "border-primary text-primary") : "border-transparent font-medium text-slate-600 hover:text-ink",
          )}
        >
          <FixedWidthLabel>{tab.label}</FixedWidthLabel>
          <span className="ml-1 text-sm tabular-nums">{tab.n}</span>
        </button>
      ))}
    </div>
    </div>
  );
}

const STATUS_UNDERLINE: Record<ScholarshipStatus, string> = {
  eligible: "border-eligible-solid text-eligible",
  needs_check: "border-check-solid text-check",
  ineligible: "border-ineligible-solid text-ineligible",
};

export function StatusTabs({ counts, total, value, onChange }: {
  counts: Record<ScholarshipStatus, number>;
  total: number;
  value: "all" | ScholarshipStatus;
  onChange: (value: "all" | ScholarshipStatus) => void;
}) {
  const tabs: FilterTab<"all" | ScholarshipStatus>[] = [
    { key: "all", label: "전체", n: total },
    ...STATUS_ORDER.map((s) => ({ key: s, label: STATUS_LABELS[s], n: counts[s], active: STATUS_UNDERLINE[s] })),
  ];
  return <FilterTabs label="판정 상태 필터" tabs={tabs} value={value} onChange={onChange} />;
}

export function ResultBar({ total, query, hint, children }: { total: number; query?: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <p role="status" className={SECTION_TITLE}>
        {query ? <>&lsquo;{query}&rsquo; 검색 결과 </> : "장학 공고 "}
        <Count>{total}건</Count>
        {hint && <span className="ml-2 font-sans text-xs font-medium tracking-normal text-slate-500">{hint}</span>}
      </p>
      {children && <div className="ml-auto flex items-center gap-3">{children}</div>}
    </div>
  );
}
