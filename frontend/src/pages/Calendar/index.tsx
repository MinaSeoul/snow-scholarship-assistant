import { SectionTitle } from "@/components/common/SectionTitle";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { EmptyState } from "@/components/common/EmptyState";
import { FilterPanel, StatusTabs } from "@/components/common/FilterPanel";
import { CATEGORIES, type Category } from "@/components/common/ListFilters";
import { Layout } from "@/components/common/Layout";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { ListItemCard } from "@/components/common/ListItemCard";
import { ViewToggle } from "@/components/common/ViewToggle";
import { useStudent } from "@/hooks/useStudent";
import {
  buildEvents,
  EVENT_KIND_LABELS,
  groupByDate,
  kstToday,
  monthGrid,
  monthOf,
  shiftMonth,
  CHIP_BASE,
  STATUS_CHIP,
  STATUS_DOT,
  type CalendarEvent,
  type CalendarEventKind,
} from "@/lib/calendar";
import { STATUS_LABELS, STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { nextDeadline } from "@/lib/deadline";
import { formatMonthDay } from "@/lib/format";
import { refreshStudentList, useStudentList } from "@/lib/notifications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const SHORT_KIND: Record<CalendarEventKind, string> = {
  deadline_school: "마감",
  deadline_foundation: "마감",
  start: "시작",
  announce: "발표",
};
const isDeadline = (kind: CalendarEventKind) => kind === "deadline_school" || kind === "deadline_foundation";

function chipGroups(events: CalendarEvent[]) {
  const groups = new Map<string, { key: string; label: string; status: ScholarshipStatus; deadline: boolean; events: CalendarEvent[] }>();
  for (const e of events) {
    const label = SHORT_KIND[e.kind];
    const status = e.item.status as ScholarshipStatus;
    const key = `${label}-${status}`;
    const group = groups.get(key) ?? { key, label, status, deadline: isDeadline(e.kind), events: [] };
    group.events.push(e);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** 검색어 비교용: 공백을 빼고 대소문자 구분 없이 (서버 목록 검색과 같은 규칙) */
const fold = (text: string) => text.replace(/\s+/g, "").toLowerCase();
const readStatus = (value: string | null): "all" | ScholarshipStatus => (STATUS_ORDER.includes(value as ScholarshipStatus) ? (value as ScholarshipStatus) : "all");

export default function CalendarPage() {
  const { studentId } = useStudent();
  const list = useStudentList(studentId);
  const { scraps } = useScraps(studentId);
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = searchParams.get("scope") === "saved" ? "saved" : "all";
  const today = kstToday();
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState(today);
  // 필터는 리스트와 같게 주소(?q=&status=&source=&category=&period=)에 둔다 → 상세에 갔다 와도 그대로
  const q = searchParams.get("q") ?? "";
  const status = readStatus(searchParams.get("status"));
  const source = readSource(searchParams.get("source"));
  const categoryParam = searchParams.get("category");
  const category = CATEGORIES.includes(categoryParam as Category) ? (categoryParam as Category) : null;
  const period = readPeriod(searchParams.get("period"));
  function setParam(key: string, value: string | null) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }
  const [details, setDetails] = useState<Map<string, ScholarshipDetail>>(() => new Map());

  const visible = useMemo(() => [...(list?.items ?? [])], [list]);

  // 모집 시작·발표일은 공고 상세에만 있어서 따로 불러온다 (마감일은 먼저 보여 준다)
  useEffect(() => {
    let alive = true;
    const missing = visible.filter((item) => !details.has(item.scholarship_id));
    if (missing.length === 0) return;
    void Promise.allSettled(missing.map((item) => scholarshipApi.get(item.scholarship_id))).then((results) => {
      if (!alive) return;
      setDetails((prev) => {
        const next = new Map(prev);
        for (const r of results) if (r.status === "fulfilled") next.set(r.value.id, r.value);
        return next;
      });
    });
    return () => {
      alive = false;
    };
    // details는 일부러 뺀다: 불러온 뒤 다시 돌지 않도록
  }, [visible]);

  const savedIds = useMemo(() => new Set(scraps.map((s) => s.scholarship_id)), [scraps]);
  const inScope = visible.filter((item) => scope === "all" || savedIds.has(item.scholarship_id));
  const folded = fold(q);
  // 판정을 뺀 나머지 필터(검색어 포함). 판정 탭 숫자는 여기서 센다 (리스트와 같음)
  const base = inScope.filter(
    (item) =>
      (!folded || fold(item.name).includes(folded) || fold(details.get(item.scholarship_id)?.organization ?? "").includes(folded))
      && (source === "all" || item.source === source)
      && (!category || item.category === category)
      && (period === "all" || item.closed === (period === "closed")),
  );
  const shown = status === "all" ? base : base.filter((item) => item.status === status);
  const categories = CATEGORIES.filter((option) => inScope.some((item) => item.category === option));
  const events = useMemo(
    () => buildEvents(shown, details),
    [shown.map((i) => i.scholarship_id).join(","), details],
  );
  const byDate = useMemo(() => groupByDate(events), [events]);
  const grid = monthGrid(month);
  const dayEvents = byDate.get(selected) ?? [];
  const statusCounts = Object.fromEntries(STATUS_ORDER.map((s) => [s, base.filter((i) => i.status === s).length])) as Record<ScholarshipStatus, number>;
  function goToday() {
    setMonth(monthOf(today));
    setSelected(today);
  }

  return (
    <Layout>
      <PageTitle
        eyebrow="CALENDAR"
        title={scope === "saved" ? "관심 공고 캘린더" : "장학 캘린더"}
        description="모집 시작·마감·발표 날짜를 내 자격 판정 색으로 보여 드려요."
        action={<ViewToggle current="calendar" listHref={scope === "saved" ? "/saved" : "/scholarships"} calendarHref={`/calendar${scope === "saved" ? "?scope=saved" : ""}`} />}
      />

      {!list && <Loading label="캘린더를 준비하고 있어요." />}

      {list && (
        <>
          {/* 리스트와 같은 필터 (정렬만 없음: 캘린더는 날짜 순서) */}
          <FilterPanel
            tabs={<StatusTabs counts={statusCounts} total={base.length} value={status} onChange={(v) => setParam("status", v === "all" ? null : v)} />}
            search={{ value: q, onSearch: (v) => setParam("q", v.trim() || null) }}
            filters={{
              source,
              period,
              onSource: (v: SourceFilter) => setParam("source", v === "all" ? null : v),
              onPeriod: (v: PeriodFilter) => setParam("period", v === "all" ? null : v),
            }}
            category={{ options: categories, value: category, onChange: (v) => setParam("category", v) }}
          />

          {scope === "saved" && savedIds.size === 0 ? (
            <EmptyState title="아직 저장한 공고가 없어요" description="리스트에서 책갈피를 누르면 관심 공고의 날짜만 모아 볼 수 있어요." />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_440px]">
              <div className="surface self-start overflow-hidden">
                {/* 달 이동은 달력 바로 위에: 「‹ 2026년 12월 ›」 왼쪽, 「오늘」 오른쪽 */}
                <div className="flex items-center justify-between gap-3 border-b px-3 py-2.5 sm:px-4">
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="이전 달" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-purple-50"><ChevronLeft className="h-5 w-5" /></button>
                    <p className="min-w-[7.5rem] text-center text-lg font-extrabold tabular-nums text-slate-900" aria-live="polite">{month.year}년 {month.month}월</p>
                    <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="다음 달" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-purple-50"><ChevronRight className="h-5 w-5" /></button>
                  </div>
                  <button type="button" onClick={goToday} className="h-8 rounded-lg border bg-white px-3 text-sm font-bold text-slate-600 hover:bg-purple-50">오늘</button>
                </div>
                <div className="grid grid-cols-7 border-b bg-purple-50 text-center text-xs font-bold text-slate-500">
                  {WEEKDAYS.map((d, i) => <div key={d} className={cn("py-2", i === 0 && "text-ineligible", i === 6 && "text-purple-600")}>{d}</div>)}
                </div>
                <div role="grid" aria-label={`${month.year}년 ${month.month}월`}>
                  {grid.map((week) => (
                    <div key={week[0].date} role="row" className="grid grid-cols-7 border-b last:border-b-0">
                      {week.map((cell) => {
                        const cellEvents = byDate.get(cell.date) ?? [];
                        const isToday = cell.date === today;
                        const isSelected = cell.date === selected;
                        return (
                          <button
                            key={cell.date}
                            type="button"
                            role="gridcell"
                            aria-selected={isSelected}
                            aria-label={`${cell.date}${cellEvents.length ? `, 일정 ${cellEvents.length}개` : ""}`}
                            onClick={() => setSelected(cell.date)}
                            className={cn(
                              "flex min-h-[4.5rem] flex-col gap-1 border-r p-1 text-left align-top last:border-r-0 sm:min-h-[5rem] sm:p-1.5",
                              !cell.inMonth && "bg-purple-50",
                              isSelected ? "bg-brand-soft/60 ring-2 ring-inset ring-brand" : "hover:bg-purple-50",
                            )}
                          >
                            <span className={cn(
                              "grid h-6 w-6 place-items-center rounded-full text-xs font-bold",
                              isToday ? "bg-brand text-white" : cell.inMonth ? "text-slate-700" : "text-slate-300",
                            )}>
                              {cell.day}
                            </span>
                            <span className="hidden w-full flex-col gap-0.5 sm:flex">
                              {chipGroups(cellEvents).map((g) => (
                                <span
                                  key={g.key}
                                  title={g.events.map((e) => `${EVENT_KIND_LABELS[e.kind]} · ${e.item.name}`).join("\n")}
                                  className={cn(
                                    CHIP_BASE,
                                    STATUS_CHIP[g.status],
                                    g.deadline ? "font-bold" : "border-dashed bg-white font-semibold",
                                    cell.date < today && "opacity-60",
                                  )}
                                >
                                  {g.label} {g.events.length}
                                </span>
                              ))}
                            </span>
                            <span className="flex flex-wrap gap-0.5 sm:hidden">
                              {cellEvents.slice(0, 6).map((e) => <span key={e.key} className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[e.item.status as ScholarshipStatus])} />)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <aside className="surface self-start p-3 lg:sticky lg:top-24">
                <SectionTitle count={dayEvents.length > 0 ? dayEvents.length : undefined}>{formatMonthDay(selected)}{selected === today && <span className="ml-1.5 text-xs font-semibold text-brand">오늘</span>}</SectionTitle>
                {dayEvents.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">이날은 일정이 없어요.</p>
                ) : (
                    // 카드는 리스트와 같은 장학금 카드 (좁은 칸용 작은 크기)
                  <ul className="mt-3 space-y-3">
                    {dayEvents.map((e: CalendarEvent) => (
                      <li key={e.key}>
                        <ListItemCard item={e.item} deadline={nextDeadline(e.item)} compact />
                      </li>
                    ))}
                  </ul>
                )}
              </aside>
            </div>
          )}
        </>
      )}
      {/* 학생이 바뀌면 대화를 새로 시작 */}
      <ChatLauncher key={studentId ?? ""} studentId={studentId} entry="calendar" onJudgeChanged={() => studentId && refreshStudentList(studentId)} />
    </Layout>
  );
}
