/**
 * 캘린더 보기: 판정 목록(/list)과 공고 상세의 날짜를 달력 칸에 올린다.
 * 날짜는 서버가 한국 시간(+09:00)으로 주므로 앞 10자리(YYYY-MM-DD)를 그대로 쓴다.
 */
import type { ScholarshipDetail, ScholarshipListItem } from "@/api/client";
import type { ScholarshipStatus } from "@/lib/constants";

export const STATUS_CHIP: Record<ScholarshipStatus, string> = {
  eligible: "border-eligible-line bg-eligible-soft text-eligible",
  needs_check: "border-check-line bg-check-soft text-check",
  ineligible: "border-ineligible-line bg-ineligible-soft text-ineligible",
};
export const STATUS_DOT: Record<ScholarshipStatus, string> = {
  eligible: "bg-eligible-solid",
  needs_check: "bg-check-solid",
  ineligible: "bg-ineligible-solid",
};
export const chipClass = (status?: ScholarshipStatus) => (status ? STATUS_CHIP[status] : "border-purple-200 bg-purple-50 text-primary");
export const dotClass = (status?: ScholarshipStatus) => (status ? STATUS_DOT[status] : "bg-primary");
export const CHIP_BASE = "block w-full truncate rounded border px-1.5 py-0.5 text-[11px] leading-4";

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

export type CalendarEventKind = "start" | "deadline_school" | "deadline_foundation" | "announce";

export const EVENT_KIND_LABELS: Record<CalendarEventKind, string> = {
  start: "모집 시작",
  deadline_school: "교내 마감",
  deadline_foundation: "재단 마감",
  announce: "결과 발표",
};

/** 같은 날 안에서 보여 줄 순서: 마감이 먼저 */
const KIND_ORDER: Record<CalendarEventKind, number> = { deadline_school: 0, deadline_foundation: 1, start: 2, announce: 3 };
const STATUS_ORDER: Record<string, number> = { eligible: 0, needs_check: 1, ineligible: 2 };

export interface CalendarItem {
  scholarship_id: string;
  name: string;
  rolling?: boolean | null;
  deadline_school?: string | null;
  deadline_foundation?: string | null;
  status?: ScholarshipStatus;
}

export function toCalendarItem(scholarship: ScholarshipDetail): CalendarItem & { scholarship: ScholarshipDetail } {
  const { id, name, rolling, deadlines } = scholarship;
  return { scholarship_id: id, name, rolling, deadline_school: deadlines?.school, deadline_foundation: deadlines?.foundation, scholarship };
}

export interface CalendarEvent<T extends CalendarItem = ScholarshipListItem> {
  key: string;
  date: string;
  kind: CalendarEventKind;
  item: T;
}

export function buildEvents<T extends CalendarItem>(items: T[], details: Map<string, ScholarshipDetail>): CalendarEvent<T>[] {
  const events: CalendarEvent<T>[] = [];
  const push = (item: T, kind: CalendarEventKind, value: string | null | undefined) => {
    if (!value) return;
    events.push({ key: `${item.scholarship_id}:${kind}`, date: value.slice(0, 10), kind, item });
  };
  for (const item of items) {
    // 상시 모집은 마감일이 회계연도 말 등이라 달력에 올리지 않는다
    if (!item.rolling) {
      push(item, "deadline_school", item.deadline_school);
      push(item, "deadline_foundation", item.deadline_foundation);
    }
    const detail = details.get(item.scholarship_id);
    if (detail) {
      push(item, "start", detail.recruit_start);
      push(item, "announce", detail.announce_at);
    }
  }
  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (STATUS_ORDER[a.item.status ?? ""] ?? 0) - (STATUS_ORDER[b.item.status ?? ""] ?? 0),
  );
}

export function groupByDate<T extends CalendarItem>(events: CalendarEvent<T>[]): Map<string, CalendarEvent<T>[]> {
  const map = new Map<string, CalendarEvent<T>[]>();
  for (const e of events) map.set(e.date, [...(map.get(e.date) ?? []), e]);
  return map;
}

export function kstToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

export interface Month {
  year: number;
  /** 1~12 */
  month: number;
}

export function monthOf(isoDate: string): Month {
  const [y, m] = isoDate.split("-").map(Number);
  return { year: y, month: m };
}

export function shiftMonth({ year, month }: Month, delta: number): Month {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function iso(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 일요일 시작 주 단위 달력 칸. 앞뒤 달 날짜는 inMonth=false */
export function monthGrid({ year, month }: Month): { date: string; day: number; inMonth: boolean }[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const start = new Date(first);
  start.setUTCDate(1 - first.getUTCDay());
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = Math.ceil((first.getUTCDay() + lastDay) / 7);
  const grid: { date: string; day: number; inMonth: boolean }[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(start);
      cur.setUTCDate(start.getUTCDate() + w * 7 + d);
      const y = cur.getUTCFullYear();
      const m = cur.getUTCMonth() + 1;
      row.push({ date: iso(y, m, cur.getUTCDate()), day: cur.getUTCDate(), inMonth: m === month });
    }
    grid.push(row);
  }
  return grid;
}
