import { SectionTitle } from "@/components/common/SectionTitle";
import { CalendarCheck, ChevronLeft, ChevronRight, Megaphone } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ScholarshipListItem } from "@/api/client";
import { FilterPanel, StatusTabs } from "./FilterPanel";
import { countByStatus, useListFilters } from "@/hooks/useListFilters";
import { ListItemCard } from "./ListItemCard";
import { addDays, kstToday, monthGrid, monthOf, CHIP_BASE, STATUS_CHIP, STATUS_DOT, type Month } from "@/lib/calendar";
import { STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { nextDeadline } from "@/lib/deadline";
import { formatMonthDay } from "@/lib/format";
import { BASIS_LABELS, findAroundNow, roundDate, roundsByBasis, useHistories, WINDOW_AFTER_DAYS, WINDOW_BEFORE_DAYS } from "@/lib/history";
import { cn } from "@/lib/utils";

const BASIS_ICONS = { recruit_start: CalendarCheck, posted_at: Megaphone } as const;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const monthKey = (m: Month) => m.year * 12 + m.month;

/**
 * 작년 이맘때 열린 공고 (달력). 예년 같은 시기(2주 전~30일 뒤)에 열렸던 회차를
 * 올해 달력의 같은 시기 칸에 올려서, 곧 다시 열릴 수 있는 공고를 미리 준비하게 한다.
 * 과거 기준이라 올해 일정을 단정하지 않는다.
 */
export function LastYearSection({ items, studentId }: { items: ScholarshipListItem[]; studentId: string }) {
  const { status, matches, searching, searchFailed, setStatus, search, filters, categoryFor } = useListFilters(studentId);
  const today = kstToday();
  const windowStart = addDays(today, -WINDOW_BEFORE_DAYS);
  const windowEnd = addDays(today, WINDOW_AFTER_DAYS);
  const ids = useMemo(() => items.map((i) => i.scholarship_id), [items]);
  const histories = useHistories(ids);

  const allRows = useMemo(() => {
    if (!histories) return null;
    return items
      .flatMap((item) => {
        const h = histories.get(item.scholarship_id);
        const match = h ? findAroundNow(h, today) : null;
        // 예년 회차를 올해 달력의 같은 시기로 옮긴 날짜
        return h && match ? [{ item, match, date: addDays(today, match.offsetDays) }] : [];
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [histories, items, today]);

  const base = useMemo(() => (allRows ?? []).filter(({ item }) => matches(item)), [allRows, matches]);
  const rows = useMemo(
    () => (allRows ? base.filter(({ item }) => status === "all" || item.status === status) : null),
    [allRows, base, status],
  );
  const byDate = useMemo(() => {
    const map = new Map<string, NonNullable<typeof rows>>();
    for (const r of rows ?? []) map.set(r.date, [...(map.get(r.date) ?? []), r]);
    return map;
  }, [rows]);

  const firstMonth = monthOf(windowStart);
  const lastMonth = monthOf(windowEnd);
  const [month, setMonth] = useState<Month>(() => monthOf(today));
  const [selected, setSelected] = useState(today);

  useEffect(() => {
    if (!rows || rows.length === 0 || byDate.has(selected)) return;
    const first = rows.find((r) => r.date >= today) ?? rows[0];
    setSelected(first.date);
    setMonth(monthOf(first.date));
  }, [rows, byDate]);

  function goToday() {
    setMonth(monthOf(today));
    setSelected(today);
  }

  const dayRows = byDate.get(selected) ?? [];
  const emptyMessage = searching
    ? "공고를 찾고 있어요."
    : searchFailed
      ? "공고를 검색하지 못했어요. 다시 검색해 주세요."
      : allRows?.length === 0
        ? "예년 이맘때 열렸던 공고가 없어요."
        : rows?.length === 0
          ? "선택한 조건에 맞는 공고가 없어요."
          : "이날 열렸던 공고가 없어요.";
  const canPrev = monthKey(month) > monthKey(firstMonth);
  const canNext = monthKey(month) < monthKey(lastMonth);
  const shift = (delta: number) => setMonth((m) => monthOf(addDays(`${m.year}-${String(m.month).padStart(2, "0")}-15`, delta * 31)));

  return (
    <section aria-label="작년 이맘때 열렸던 공고">
      {allRows && (
        <FilterPanel
          tabs={<StatusTabs counts={countByStatus(base.map(({ item }) => item))} total={base.length} value={status} onChange={setStatus} />}
          search={search}
          filters={filters}
          category={categoryFor(allRows.map(({ item }) => item))}
        />
      )}
      {!allRows || !rows ? (
        <p className="surface p-4 text-sm text-slate-500">예년 공고 시기를 불러오고 있어요.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_440px]">
          <div className="surface self-start overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b px-3 py-2.5 sm:px-4">
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => shift(-1)} disabled={!canPrev} aria-label="이전 달" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-purple-50 disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
                <p className="min-w-[7.5rem] text-center text-lg font-extrabold tabular-nums text-slate-900" aria-live="polite">{month.year}년 {month.month}월</p>
                <button type="button" onClick={() => shift(1)} disabled={!canNext} aria-label="다음 달" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-purple-50 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
              </div>
              <button type="button" onClick={goToday} className="h-8 rounded-lg border bg-white px-3 text-sm font-bold text-slate-600 hover:bg-purple-50">오늘</button>
            </div>
            <div className="grid grid-cols-7 border-b bg-purple-50 text-center text-xs font-bold text-slate-500">
              {WEEKDAYS.map((d, i) => <div key={d} className={cn("py-2", i === 0 && "text-ineligible", i === 6 && "text-purple-600")}>{d}</div>)}
            </div>
            <div role="grid" aria-label={`${month.year}년 ${month.month}월, 예년 이맘때 열린 공고`}>
              {monthGrid(month).map((week) => (
                <div key={week[0].date} role="row" className="grid grid-cols-7 border-b last:border-b-0">
                  {week.map((cell) => {
                    const cellRows = byDate.get(cell.date) ?? [];
                    const inWindow = cell.date >= windowStart && cell.date <= windowEnd;
                    const isSelected = cell.date === selected;
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        role="gridcell"
                        aria-selected={isSelected}
                        aria-label={`${cell.date}${cellRows.length ? `, 예년에 열린 공고 ${cellRows.length}개` : ""}`}
                        onClick={() => setSelected(cell.date)}
                        className={cn(
                          "flex min-h-[4.5rem] flex-col gap-1 border-r p-1 text-left align-top last:border-r-0 sm:min-h-[5rem] sm:p-1.5",
                          (!inWindow || !cell.inMonth) && "bg-purple-50",
                          isSelected ? "bg-brand-soft/60 ring-2 ring-inset ring-brand" : "hover:bg-purple-50",
                        )}
                      >
                        <span className={cn(
                          "grid h-6 w-6 place-items-center rounded-full text-xs font-bold",
                          cell.date === today ? "bg-brand text-white" : cell.inMonth && inWindow ? "text-slate-700" : "text-slate-300",
                        )}>
                          {cell.day}
                        </span>
                        <span className="hidden w-full flex-col gap-0.5 sm:flex">
                          {STATUS_ORDER.flatMap((s) => {
                            const matched = cellRows.filter((r) => r.item.status === s);
                            return matched.length === 0 ? [] : [(
                              <span
                                key={s}
                                title={matched.map((r) => `${r.item.name} · ${BASIS_LABELS[r.match.round.basis]} ${roundDate(r.match.round)}`).join("\n")}
                                className={cn(CHIP_BASE, "font-bold", STATUS_CHIP[s], cell.date < today && "opacity-60")}
                              >
                                공고 {matched.length}
                              </span>
                            )];
                          })}
                        </span>
                        <span className="flex flex-wrap gap-0.5 sm:hidden">
                          {cellRows.map((r) => <span key={r.item.scholarship_id} className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[r.item.status as ScholarshipStatus])} />)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <aside className="surface self-start p-3 lg:sticky lg:top-24">
            <SectionTitle count={dayRows.length > 0 ? dayRows.length : undefined}>{formatMonthDay(selected)}{selected === today && <span className="ml-1.5 text-xs font-semibold text-brand">오늘</span>}</SectionTitle>
            {dayRows.length === 0 && <p role="status" className="mt-3 text-sm text-slate-500">{emptyMessage}</p>}
            <div className={cn("grid gap-3", dayRows.length > 0 && "mt-3")}>
              {dayRows.map(({ item, match }) => (
                <ListItemCard
                  key={item.scholarship_id}
                  item={item}
                  deadline={nextDeadline(item)}
                  compact
                  footer={
                    <div className="-mx-4 -mb-4 flex items-start gap-2 rounded-b-xl border-t border-purple-200 bg-purple-50 px-4 py-2.5 text-[11px] leading-4">
                      <dl className="grid gap-1">
                        {roundsByBasis(match.rounds).map(({ basis, label, dates }) => {
                          const Icon = BASIS_ICONS[basis];
                          return (
                          <div key={label} className="flex gap-2">
                            <dt className="flex shrink-0 items-center gap-1.5 font-bold text-purple-700"><Icon className="h-3.5 w-3.5" aria-hidden />{label}</dt>
                            <dd className="tabular-nums text-slate-500">{dates.join(" · ")}</dd>
                          </div>
                          );
                        })}
                      </dl>
                    </div>
                  }
                />
              ))}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
