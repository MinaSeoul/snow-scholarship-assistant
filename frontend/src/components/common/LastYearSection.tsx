import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import type { ScholarshipListItem } from "@/api/client";
import { ListItemCard } from "./ListItemCard";
import { addDays, kstToday, monthGrid, monthOf, STATUS_CHIP, STATUS_DOT, type Month } from "@/lib/calendar";
import type { ScholarshipStatus } from "@/lib/constants";
import { nextDeadline } from "@/lib/deadline";
import { formatMonthDay } from "@/lib/format";
import { BASIS_LABELS, findAroundNow, roundWhen, useHistories, WINDOW_AFTER_DAYS, WINDOW_BEFORE_DAYS, windowLabel } from "@/lib/history";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const MAX_CHIPS = 2;

const monthKey = (m: Month) => m.year * 12 + m.month;

/**
 * 작년 이맘때 열린 공고 (달력). 예년 같은 시기(2주 전~30일 뒤)에 열렸던 회차를
 * 올해 달력의 같은 시기 칸에 올려서, 곧 다시 열릴 수 있는 공고를 미리 준비하게 한다.
 * 과거 기준이라 올해 일정을 단정하지 않는다.
 */
export function LastYearSection({ items }: { items: ScholarshipListItem[] }) {
  const today = kstToday();
  const windowStart = addDays(today, -WINDOW_BEFORE_DAYS);
  const windowEnd = addDays(today, WINDOW_AFTER_DAYS);
  const ids = useMemo(() => items.map((i) => i.scholarship_id), [items]);
  const histories = useHistories(ids);
  const { hash } = useLocation();
  const sectionRef = useRef<HTMLElement>(null);

  const rows = useMemo(() => {
    if (!histories) return null;
    return items
      .flatMap((item) => {
        const h = histories.get(item.scholarship_id);
        const match = h ? findAroundNow(h, today) : null;
        // 예년 회차를 올해 달력의 같은 시기로 옮긴 날짜
        return h && match ? [{ item, history: h, match, date: addDays(today, match.offsetDays) }] : [];
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [histories, items, today]);

  const byDate = useMemo(() => {
    const map = new Map<string, NonNullable<typeof rows>>();
    for (const r of rows ?? []) map.set(r.date, [...(map.get(r.date) ?? []), r]);
    return map;
  }, [rows]);

  const firstMonth = monthOf(windowStart);
  const lastMonth = monthOf(windowEnd);
  const [month, setMonth] = useState<Month>(() => monthOf(today));
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!rows || rows.length === 0 || selected) return;
    const first = rows.find((r) => r.date >= today) ?? rows[0];
    setSelected(first.date);
    setMonth(monthOf(first.date));
  }, [rows, selected, today]);

  // /saved#last-year(예전 /timing)로 들어오면 다 불러온 뒤 이 섹션으로 이동
  const loaded = rows !== null;
  useEffect(() => {
    if (loaded && hash === "#last-year") sectionRef.current?.scrollIntoView({ block: "start" });
  }, [loaded, hash]);

  const dayRows = selected ? byDate.get(selected) ?? [] : [];
  const canPrev = monthKey(month) > monthKey(firstMonth);
  const canNext = monthKey(month) < monthKey(lastMonth);
  const shift = (delta: number) => setMonth((m) => monthOf(addDays(`${m.year}-${String(m.month).padStart(2, "0")}-15`, delta * 31)));

  return (
    <section ref={sectionRef} aria-labelledby="last-year" className="mt-10 scroll-mt-24">
      <div className="mb-3">
        <h2 id="last-year" className="flex items-center gap-1.5 text-lg font-extrabold"><History className="h-5 w-5 text-brand" />작년 이맘때 열린 공고</h2>
        <p className="text-wrap-ko mt-1 text-sm text-slate-600">
          예년 {windowLabel(today)} 무렵에 열렸던 공고를 올해 달력에 옮겨 봤어요. 과거 기준이라 올해 일정은 확정이 아니에요.
        </p>
      </div>

      {!rows ? (
        <p className="surface p-4 text-sm text-slate-500">예년 공고 시기를 불러오고 있어요.</p>
      ) : rows.length === 0 ? (
        <p className="surface p-4 text-sm text-slate-500">예년 이맘때 열렸던 공고가 없어요.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="surface overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <button type="button" onClick={() => shift(-1)} disabled={!canPrev} aria-label="이전 달" className="grid h-8 w-8 place-items-center rounded-full border bg-white hover:bg-slate-50 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
              <p className="font-extrabold" aria-live="polite">{month.year}년 {month.month}월</p>
              <button type="button" onClick={() => shift(1)} disabled={!canNext} aria-label="다음 달" className="grid h-8 w-8 place-items-center rounded-full border bg-white hover:bg-slate-50 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-7 border-b bg-slate-50 text-center text-xs font-bold text-slate-500">
              {WEEKDAYS.map((d, i) => <div key={d} className={cn("py-1.5", i === 0 && "text-ineligible", i === 6 && "text-purple-600")}>{d}</div>)}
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
                        disabled={cellRows.length === 0}
                        aria-label={`${cell.date}${cellRows.length ? `, 예년에 열린 공고 ${cellRows.length}개` : ""}`}
                        onClick={() => setSelected(cell.date)}
                        className={cn(
                          "flex min-h-[3.75rem] flex-col gap-1 border-r p-1 text-left last:border-r-0 sm:min-h-[5.5rem] sm:p-1.5",
                          !inWindow || !cell.inMonth ? "bg-slate-50/70" : "bg-white",
                          cellRows.length > 0 && "cursor-pointer hover:bg-purple-50",
                          isSelected && "bg-brand-soft/60 ring-2 ring-inset ring-brand",
                        )}
                      >
                        <span className={cn(
                          "grid h-6 w-6 place-items-center rounded-full text-xs font-bold",
                          cell.date === today ? "bg-brand text-white" : cell.inMonth && inWindow ? "text-slate-700" : "text-slate-300",
                        )}>
                          {cell.day}
                        </span>
                        <span className="hidden w-full flex-col gap-0.5 sm:flex">
                          {cellRows.slice(0, MAX_CHIPS).map((r) => (
                            <span
                              key={r.item.scholarship_id}
                              title={`${r.item.name} · ${roundWhen(r.match.round, today)} ${BASIS_LABELS[r.match.round.basis]}`}
                              className={cn("truncate rounded border px-1 py-px text-[11px] font-semibold leading-4", STATUS_CHIP[r.item.status as ScholarshipStatus])}
                            >
                              {r.item.name}
                            </span>
                          ))}
                          {cellRows.length > MAX_CHIPS && <span className="px-1 text-[11px] font-semibold text-slate-500">+{cellRows.length - MAX_CHIPS}개</span>}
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
            <p className="border-t px-4 py-2 text-[11px] leading-5 text-slate-400">
              칸의 색은 내 자격 판정 색이에요. 흐린 칸은 이맘때 범위 밖이에요.
            </p>
          </div>

          <div className="min-w-0">
            <h3 className="mb-3 font-bold">
              {selected ? `${formatMonthDay(selected)} 무렵 예년에 열린 공고` : "날짜를 골라 주세요"}
            </h3>
            <div className="grid gap-3">
              {dayRows.map(({ item, history, match }) => {
                const everyYear = match.years.length >= 2;
                return (
                  <ListItemCard
                    key={item.scholarship_id}
                    item={item}
                    deadline={nextDeadline(item)}
                    footer={
                      <div className="-mx-4 -mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-b-xl border-t border-purple-100 bg-purple-50 px-4 py-2.5 text-xs sm:-mx-5 sm:-mb-5 sm:px-5">
                        <History aria-hidden className="h-3.5 w-3.5 shrink-0 text-brand-light" />
                        <span className="font-bold text-purple-700">{roundWhen(match.round, today)} {BASIS_LABELS[match.round.basis]}</span>
                        <span className="text-wrap-ko text-slate-500">
                          {everyYear ? `${match.years.slice().sort().join("·")}년 모두 이맘때 열렸어요` : history.message}
                        </span>
                      </div>
                    }
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
