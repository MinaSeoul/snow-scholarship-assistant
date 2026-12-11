import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { SectionTitle } from "@/components/common/SectionTitle";
import { monthGrid, shiftMonth, type Month } from "@/lib/calendar";
import { formatMonthDay } from "@/lib/format";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const NAV_BUTTON = "grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-purple-50 disabled:opacity-30";

export interface CalendarCell {
  note?: string;
  chips?: ReactNode;
  dots?: ReactNode;
  muted?: boolean;
}

export function CalendarBoard({ label, today, month, onMonth, selected, onSelect, cellFor, canPrev = true, canNext = true, count, children }: {
  label: string;
  today: string;
  month: Month;
  onMonth: (month: Month) => void;
  selected: string;
  onSelect: (date: string) => void;
  cellFor: (date: string) => CalendarCell;
  canPrev?: boolean;
  canNext?: boolean;
  count: number;
  children: ReactNode;
}) {
  function goToday() {
    const [year, value] = today.split("-").map(Number);
    onMonth({ year, month: value });
    onSelect(today);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_440px]">
      <div className="surface self-start overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b px-3 py-2.5 sm:px-4">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => onMonth(shiftMonth(month, -1))} disabled={!canPrev} aria-label="이전 달" className={NAV_BUTTON}><ChevronLeft className="h-5 w-5" /></button>
            <p className="min-w-[7.5rem] text-center text-lg font-extrabold tabular-nums text-slate-900" aria-live="polite">{month.year}년 {month.month}월</p>
            <button type="button" onClick={() => onMonth(shiftMonth(month, 1))} disabled={!canNext} aria-label="다음 달" className={NAV_BUTTON}><ChevronRight className="h-5 w-5" /></button>
          </div>
          <button type="button" onClick={goToday} className="h-8 rounded-lg border bg-white px-3 text-sm font-bold text-slate-600 hover:bg-purple-50">오늘</button>
        </div>
        <div className="grid grid-cols-7 border-b bg-purple-50 text-center text-xs font-bold text-slate-500">
          {WEEKDAYS.map((d, i) => <div key={d} className={cn("py-2", i === 0 && "text-ineligible", i === 6 && "text-purple-600")}>{d}</div>)}
        </div>
        <div role="grid" aria-label={`${month.year}년 ${month.month}월${label}`}>
          {monthGrid(month).map((week) => (
            <div key={week[0].date} role="row" className="grid grid-cols-7 border-b last:border-b-0">
              {week.map(({ date, day, inMonth }) => {
                const { note, chips, dots, muted } = cellFor(date);
                const active = inMonth && !muted;
                const isSelected = date === selected;
                return (
                  <button
                    key={date}
                    type="button"
                    role="gridcell"
                    aria-selected={isSelected}
                    aria-label={note ? `${date}, ${note}` : date}
                    onClick={() => onSelect(date)}
                    className={cn(
                      "flex min-h-[4.5rem] flex-col gap-1 border-r p-1 text-left align-top last:border-r-0 sm:min-h-[5rem] sm:p-1.5",
                      !active && "bg-purple-50",
                      isSelected ? "bg-brand-soft/60 ring-2 ring-inset ring-brand" : "hover:bg-purple-50",
                    )}
                  >
                    <span className={cn(
                      "grid h-6 w-6 place-items-center rounded-full text-xs font-bold",
                      date === today ? "bg-brand text-white" : active ? "text-slate-700" : "text-slate-300",
                    )}>
                      {day}
                    </span>
                    <span className="hidden w-full flex-col gap-0.5 sm:flex">{chips}</span>
                    <span className="flex flex-wrap gap-0.5 sm:hidden">{dots}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <aside className="surface self-start p-3 lg:sticky lg:top-24">
        <SectionTitle count={count > 0 ? count : undefined}>{formatMonthDay(selected)}{selected === today && <span className="ml-1.5 text-xs font-semibold text-brand">오늘</span>}</SectionTitle>
        {children}
      </aside>
    </div>
  );
}
