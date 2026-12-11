import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { EmptyState } from "@/components/common/EmptyState";
import { FilterPanel, StatusFilterChips } from "@/components/common/FilterPanel";
import { CATEGORIES, CategoryTabs, type Category } from "@/components/common/ListFilters";
import { Layout } from "@/components/common/Layout";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { StatusBadge } from "@/components/common/StatusBadge";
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
  STATUS_CHIP,
  STATUS_DOT,
  type CalendarEvent,
  type CalendarEventKind,
} from "@/lib/calendar";
import { STATUS_LABELS, STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { formatMonthDay } from "@/lib/format";
import { refreshStudentList, useStudentList } from "@/lib/notifications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const CHIP = STATUS_CHIP;
const DOT = STATUS_DOT;
const SHORT_KIND: Record<CalendarEventKind, string> = {
  deadline_school: "마감",
  deadline_foundation: "마감",
  start: "시작",
  announce: "발표",
};
const isDeadline = (kind: CalendarEventKind) => kind === "deadline_school" || kind === "deadline_foundation";
const MAX_CHIPS = 3;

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
  // 판정을 뺀 나머지 필터(검색어 포함). 판정 버튼 숫자는 여기서 센다 (리스트와 같음)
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
        title="장학 캘린더"
        description="모집 시작·마감·발표 날짜를 내 자격 판정 색으로 보여 드려요."
        action={<ViewToggle current="calendar" listHref={scope === "saved" ? "/saved" : "/scholarships"} calendarHref={`/calendar${scope === "saved" ? "?scope=saved" : ""}`} />}
      />

      {!list && <Loading label="캘린더를 준비하고 있어요." />}

      {list && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="보는 공고" className="inline-flex rounded-lg border bg-slate-100 p-0.5">
                {([["all", "전체 공고"], ["saved", `관심 공고 ${savedIds.size}`]] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={scope === key}
                    onClick={() => setParam("scope", key === "saved" ? "saved" : null)}
                    className={cn("h-8 whitespace-nowrap rounded-md px-3 text-sm font-bold", scope === key ? "bg-white text-brand shadow-sm" : "text-slate-500 hover:text-slate-800")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 리스트와 같은 필터 (정렬만 없음: 캘린더는 날짜 순서) */}
          <FilterPanel
            tabs={
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-4 sm:px-6">
                <StatusFilterChips counts={statusCounts} total={base.length} value={status} onChange={(v) => setParam("status", v === "all" ? null : v)} />
                <div className="flex min-w-0 items-center gap-3 sm:ml-auto">
                  <span className="shrink-0 text-sm text-slate-500" aria-hidden>장학 유형</span>
                  <div className="min-w-0 overflow-x-auto">
                    <CategoryTabs options={categories} value={category} onChange={(v) => setParam("category", v)} />
                  </div>
                </div>
              </div>
            }
            search={{ value: q, onSearch: (v) => setParam("q", v.trim() || null) }}
            filters={{
              source,
              period,
              onSource: (v: SourceFilter) => setParam("source", v === "all" ? null : v),
              onPeriod: (v: PeriodFilter) => setParam("period", v === "all" ? null : v),
            }}
          />

          {scope === "saved" && savedIds.size === 0 ? (
            <EmptyState title="아직 저장한 공고가 없어요" description="리스트에서 책갈피를 누르면 관심 공고의 날짜만 모아 볼 수 있어요." />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="surface overflow-hidden">
                {/* 달 이동은 달력 바로 위에: 「‹ 2026년 12월 ›」 왼쪽, 「오늘」 오른쪽 */}
                <div className="flex items-center justify-between gap-3 border-b px-3 py-2.5 sm:px-4">
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="이전 달" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronLeft className="h-5 w-5" /></button>
                    <p className="min-w-[7.5rem] text-center text-lg font-extrabold tabular-nums text-slate-900" aria-live="polite">{month.year}년 {month.month}월</p>
                    <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="다음 달" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronRight className="h-5 w-5" /></button>
                  </div>
                  <button type="button" onClick={goToday} className="h-8 rounded-lg border bg-white px-3 text-sm font-bold text-slate-600 hover:bg-slate-50">오늘</button>
                </div>
                <div className="grid grid-cols-7 border-b bg-slate-50 text-center text-xs font-bold text-slate-500">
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
                              "flex min-h-[4.5rem] flex-col gap-1 border-r p-1 text-left align-top last:border-r-0 sm:min-h-[6.5rem] sm:p-1.5",
                              !cell.inMonth && "bg-slate-50/60",
                              isSelected ? "bg-brand-soft/60 ring-2 ring-inset ring-brand" : "hover:bg-slate-50",
                            )}
                          >
                            <span className={cn(
                              "grid h-6 w-6 place-items-center rounded-full text-xs font-bold",
                              isToday ? "bg-brand text-white" : cell.inMonth ? "text-slate-700" : "text-slate-300",
                            )}>
                              {cell.day}
                            </span>
                            <span className="hidden w-full flex-col gap-0.5 sm:flex">
                              {cellEvents.slice(0, MAX_CHIPS).map((e) => (
                                <span
                                  key={e.key}
                                  title={`${EVENT_KIND_LABELS[e.kind]} · ${e.item.name}`}
                                  className={cn(
                                    "truncate rounded border px-1 py-px text-[11px] leading-4",
                                    CHIP[e.item.status as ScholarshipStatus],
                                    isDeadline(e.kind) ? "font-bold" : "border-dashed bg-white font-semibold",
                                    cell.date < today && "opacity-50",
                                  )}
                                >
                                  {SHORT_KIND[e.kind]} {e.item.name}
                                </span>
                              ))}
                              {cellEvents.length > MAX_CHIPS && <span className="px-1 text-[11px] font-semibold text-slate-500">+{cellEvents.length - MAX_CHIPS}개</span>}
                            </span>
                            <span className="flex flex-wrap gap-0.5 sm:hidden">
                              {cellEvents.slice(0, 6).map((e) => <span key={e.key} className={cn("h-1.5 w-1.5 rounded-full", DOT[e.item.status as ScholarshipStatus])} />)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <aside className="surface self-start p-4 lg:sticky lg:top-24">
                <h2 className="font-bold">{formatMonthDay(selected)}{selected === today && <span className="ml-1.5 text-xs font-semibold text-brand">오늘</span>}</h2>
                {dayEvents.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">이날은 일정이 없어요.</p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {dayEvents.map((e: CalendarEvent) => (
                      <li key={e.key}>
                        <Link to={`/scholarships/${encodeURIComponent(e.item.scholarship_id)}`} className="block rounded-xl border p-3 hover:border-brand-line hover:bg-slate-50">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={e.item.status as ScholarshipStatus} />
                            <span className={cn("text-xs font-bold", isDeadline(e.kind) ? "text-brand" : "text-slate-500")}>{EVENT_KIND_LABELS[e.kind]}</span>
                            {savedIds.has(e.item.scholarship_id) && <span className="text-xs font-semibold text-brand">관심 공고</span>}
                          </div>
                          <p className="text-wrap-ko mt-1.5 text-sm font-bold leading-5 text-slate-900">{e.item.name}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-4 border-t pt-3 text-[11px] leading-5 text-slate-400">
                  진한 칸은 마감, 점선 칸은 모집 시작·결과 발표예요. 상시 모집 공고는 달력에 표시하지 않아요.
                </p>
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
