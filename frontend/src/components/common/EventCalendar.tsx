import { useMemo, useState, type ReactNode } from "react";
import { CalendarBoard } from "@/components/common/CalendarBoard";
import { CHIP_BASE, chipClass, dotClass, EVENT_KIND_LABELS, groupByDate, kstToday, monthOf, type CalendarEvent, type CalendarEventKind, type CalendarItem } from "@/lib/calendar";
import { cn } from "@/lib/utils";

const SHORT_KIND: Record<CalendarEventKind, string> = {
  deadline_school: "마감",
  deadline_foundation: "마감",
  start: "시작",
  announce: "발표",
};

/** 달력 칸에 이름을 보여 줄 최대 개수. 넘으면 「+N개」로 줄인다 */
const MAX_CHIPS = 3;

export function EventCalendar<T extends CalendarItem>({ events, renderCard }: { events: CalendarEvent<T>[]; renderCard: (item: T) => ReactNode }) {
  const today = kstToday();
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState(today);
  const byDate = useMemo(() => groupByDate(events), [events]);
  const dayEvents = byDate.get(selected) ?? [];

  return (
    <CalendarBoard
      label=""
      today={today}
      month={month}
      onMonth={setMonth}
      selected={selected}
      onSelect={setSelected}
      count={dayEvents.length}
      cellFor={(date) => {
        const cellEvents = byDate.get(date) ?? [];
        return {
          note: cellEvents.length ? `일정 ${cellEvents.length}개` : undefined,
          // 일정마다 「마감 공고이름」 한 줄 (이름이 길면 줄임표, 마우스를 올리면 전체 이름)
          chips: [
            ...cellEvents.slice(0, MAX_CHIPS).map((e) => (
              <span
                key={e.key}
                title={`${EVENT_KIND_LABELS[e.kind]} · ${e.item.name}`}
                className={cn(
                  CHIP_BASE,
                  chipClass(e.item.status),
                  e.kind === "deadline_school" || e.kind === "deadline_foundation" ? "font-bold" : "border-dashed bg-white font-semibold",
                  date < today && "opacity-60",
                )}
              >
                {SHORT_KIND[e.kind]} {e.item.name}
              </span>
            )),
            ...(cellEvents.length > MAX_CHIPS ? [<span key="more" className="px-1 text-[11px] font-semibold text-slate-500">+{cellEvents.length - MAX_CHIPS}개 더</span>] : []),
          ],
          dots: cellEvents.slice(0, 6).map((e) => <span key={e.key} className={cn("h-1.5 w-1.5 rounded-full", dotClass(e.item.status))} />),
        };
      }}
    >
      {dayEvents.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">이날은 일정이 없어요.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {dayEvents.map((e) => <li key={e.key}>{renderCard(e.item)}</li>)}
        </ul>
      )}
    </CalendarBoard>
  );
}
