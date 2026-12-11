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

function chipGroups<T extends CalendarItem>(events: CalendarEvent<T>[]) {
  const groups = new Map<string, { key: string; label: string; events: CalendarEvent<T>[] }>();
  for (const event of events) {
    const label = SHORT_KIND[event.kind];
    const key = `${label}-${event.item.status ?? ""}`;
    const group = groups.get(key) ?? { key, label, events: [] };
    group.events.push(event);
    groups.set(key, group);
  }
  return [...groups.values()];
}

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
          chips: chipGroups(cellEvents).map((group) => (
            <span
              key={group.key}
              title={group.events.map((e) => `${EVENT_KIND_LABELS[e.kind]} · ${e.item.name}`).join("\n")}
              className={cn(
                CHIP_BASE,
                chipClass(group.events[0].item.status),
                group.label === "마감" ? "font-bold" : "border-dashed bg-white font-semibold",
                date < today && "opacity-60",
              )}
            >
              {group.label} {group.events.length}
            </span>
          )),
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
