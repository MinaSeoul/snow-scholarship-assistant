import { CalendarCheck, Megaphone } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CalendarBoard } from "@/components/common/CalendarBoard";
import { addDays, CHIP_BASE, chipClass, dotClass, kstToday, monthOf, type CalendarItem, type Month } from "@/lib/calendar";
import { STATUS_ORDER } from "@/lib/constants";
import { BASIS_LABELS, findAroundNow, roundDate, roundsByBasis, useHistories, WINDOW_AFTER_DAYS, WINDOW_BEFORE_DAYS, type AroundNowMatch } from "@/lib/history";
import { cn } from "@/lib/utils";

const BASIS_ICONS = { recruit_start: CalendarCheck, posted_at: Megaphone } as const;
const CHIP_ORDER = [...STATUS_ORDER, undefined];

const monthKey = (m: Month) => m.year * 12 + m.month;

function RoundsFooter({ match, wide }: { match: AroundNowMatch; wide: boolean }) {
  return (
    <div className={cn("-mx-4 -mb-4 flex items-start gap-2 rounded-b-xl border-t border-purple-200 bg-purple-50 px-4 py-2.5 text-[11px] leading-4", wide && "min-h-[57px] sm:-mx-5 sm:-mb-5 sm:px-5 sm:text-xs")}>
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
  );
}

export function LastYearCalendar<T extends CalendarItem>({ view = "calendar", items, isShown, panel, notice, renderCard }: {
  view?: "list" | "calendar";
  items: T[];
  isShown: (item: T) => boolean;
  panel: (items: T[]) => ReactNode;
  notice?: string | null;
  renderCard: (item: T, footer: ReactNode, compact: boolean) => ReactNode;
}) {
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
        return match ? [{ item, match, date: addDays(today, match.offsetDays) }] : [];
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [histories, items, today]);

  const rows = useMemo(() => allRows?.filter(({ item }) => isShown(item)) ?? null, [allRows, isShown]);
  const byDate = useMemo(() => {
    const map = new Map<string, NonNullable<typeof rows>>();
    for (const r of rows ?? []) map.set(r.date, [...(map.get(r.date) ?? []), r]);
    return map;
  }, [rows]);

  const [month, setMonth] = useState<Month>(() => monthOf(today));
  const [selected, setSelected] = useState(today);

  useEffect(() => {
    if (!rows || rows.length === 0 || byDate.has(selected)) return;
    const first = rows.find((r) => r.date >= today) ?? rows[0];
    setSelected(first.date);
    setMonth(monthOf(first.date));
  }, [rows, byDate]);

  if (!allRows || !rows) {
    return (
      <section aria-label="작년 이맘때 열렸던 공고">
        <p className="surface p-4 text-sm text-slate-500">예년 공고 시기를 불러오고 있어요.</p>
      </section>
    );
  }

  const dayRows = byDate.get(selected) ?? [];
  const emptyMessage = notice
    ?? (allRows.length === 0
      ? "예년 이맘때 열렸던 공고가 없어요."
      : rows.length === 0
        ? "선택한 조건에 맞는 공고가 없어요."
        : view === "list" ? "" : "이날 열렸던 공고가 없어요.");

  return (
    <section aria-label="작년 이맘때 열렸던 공고">
      {panel(allRows.map(({ item }) => item))}
      {view === "list" ? (
        rows.length === 0 ? (
          <p role="status" className="surface p-4 text-sm text-slate-500">{emptyMessage}</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
            {rows.map(({ item, match }) => <div key={item.scholarship_id}>{renderCard(item, <RoundsFooter match={match} wide />, false)}</div>)}
          </div>
        )
      ) : (
      <CalendarBoard
        label=", 예년 이맘때 열린 공고"
        today={today}
        month={month}
        onMonth={setMonth}
        selected={selected}
        onSelect={setSelected}
        canPrev={monthKey(month) > monthKey(monthOf(windowStart))}
        canNext={monthKey(month) < monthKey(monthOf(windowEnd))}
        count={dayRows.length}
        cellFor={(date) => {
          const cellRows = byDate.get(date) ?? [];
          return {
            muted: date < windowStart || date > windowEnd,
            note: cellRows.length ? `예년에 열린 공고 ${cellRows.length}개` : undefined,
            // 공고마다 이름 한 줄 (많으면 「+N개 더」)
            chips: [
              ...[...cellRows].sort((x, y) => CHIP_ORDER.indexOf(x.item.status) - CHIP_ORDER.indexOf(y.item.status)).slice(0, 3).map((r) => (
                <span
                  key={r.item.scholarship_id}
                  title={`${r.item.name} · ${BASIS_LABELS[r.match.round.basis]} ${roundDate(r.match.round)}`}
                  className={cn(CHIP_BASE, "font-bold", chipClass(r.item.status), date < today && "opacity-60")}
                >
                  {r.item.name}
                </span>
              )),
              ...(cellRows.length > 3 ? [<span key="more" className="px-1 text-[11px] font-semibold text-slate-500">+{cellRows.length - 3}개 더</span>] : []),
            ],
            dots: cellRows.map((r) => <span key={r.item.scholarship_id} className={cn("h-1.5 w-1.5 rounded-full", dotClass(r.item.status))} />),
          };
        }}
      >
        {dayRows.length === 0 && <p role="status" className="mt-3 text-sm text-slate-500">{emptyMessage}</p>}
        <div className={cn("grid gap-3", dayRows.length > 0 && "mt-3")}>
          {dayRows.map(({ item, match }) => <div key={item.scholarship_id}>{renderCard(item, <RoundsFooter match={match} wide={false} />, true)}</div>)}
        </div>
      </CalendarBoard>
      )}
    </section>
  );
}
