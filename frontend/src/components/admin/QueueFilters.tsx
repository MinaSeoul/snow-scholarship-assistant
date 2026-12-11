import { SOURCE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

export type SourceFilter = "all" | keyof typeof SOURCE_LABELS;
export type PeriodFilter = "all" | "open" | "closed";

const SOURCES: [SourceFilter, string][] = [["all", "교내외 전체"], ["internal", SOURCE_LABELS.internal], ["external", SOURCE_LABELS.external]];
const PERIODS: [PeriodFilter, string][] = [["all", "진행 상태 전체"], ["open", "현재 진행"], ["closed", "지난 마감"]];

export const readSource = (value: string | null): SourceFilter => SOURCES.find(([key]) => key === value)?.[0] ?? "all";
export const readPeriod = (value: string | null): PeriodFilter => PERIODS.find(([key]) => key === value)?.[0] ?? "all";

export function FilterSelect<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void; className?: string }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      aria-label={label}
      className={cn(
        "h-9 cursor-pointer appearance-none rounded-full border bg-white pl-3.5 pr-9 text-sm font-semibold",
        value === options[0][0] ? "text-slate-600" : "text-slate-900",
        className,
      )}
    >
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  );
}

export function QueueFilters({ source, period, onSource, onPeriod, selectClassName }: {
  source: SourceFilter;
  period: PeriodFilter;
  onSource: (value: SourceFilter) => void;
  onPeriod: (value: PeriodFilter) => void;
  selectClassName?: string;
}) {
  return (
    <>
      <FilterSelect label="교내·교외 필터" value={source} options={SOURCES} onChange={onSource} className={selectClassName} />
      <FilterSelect label="진행·마감 필터" value={period} options={PERIODS} onChange={onPeriod} className={selectClassName} />
    </>
  );
}
