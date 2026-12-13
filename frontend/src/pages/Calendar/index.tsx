import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { EmptyState } from "@/components/common/EmptyState";
import { EventCalendar } from "@/components/common/EventCalendar";
import { FilterPanel, StatusTabs } from "@/components/common/FilterPanel";
import { CATEGORIES, type Category } from "@/components/common/ListFilters";
import { Layout } from "@/components/common/Layout";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { ListItemCard } from "@/components/common/ListItemCard";
import { ViewToggle } from "@/components/common/ViewToggle";
import { useStudent } from "@/hooks/useStudent";
import { buildEvents } from "@/lib/calendar";
import { STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { nextDeadline } from "@/lib/deadline";
import { refreshStudentList, useStudentList } from "@/lib/notifications";
import { useScraps } from "@/lib/scraps";

/** 검색어 비교용: 공백을 빼고 대소문자 구분 없이 (서버 목록 검색과 같은 규칙) */
const fold = (text: string) => text.replace(/\s+/g, "").toLowerCase();
const readStatus = (value: string | null): "all" | ScholarshipStatus => (STATUS_ORDER.includes(value as ScholarshipStatus) ? (value as ScholarshipStatus) : "all");

export default function CalendarPage() {
  const { studentId } = useStudent();
  const list = useStudentList(studentId);
  const { scraps } = useScraps(studentId);
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = searchParams.get("scope") === "saved" ? "saved" : "all";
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
  const statusCounts = Object.fromEntries(STATUS_ORDER.map((s) => [s, base.filter((i) => i.status === s).length])) as Record<ScholarshipStatus, number>;

  return (
    <Layout>
      <PageTitle
        eyebrow={scope === "saved" ? "SAVED SCHOLARSHIPS" : "MY SCHOLARSHIPS"}
        title={scope === "saved" ? "내 관심 공고" : "내 맞춤 장학금"}
        description="모집 시작·마감·발표 날짜를 내 자격 판정 색으로 보여 드려요."
        action={<ViewToggle current="calendar" group={scope === "saved" ? "saved" : "scholarships"} />}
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
            <EventCalendar events={events} renderCard={(item) => <ListItemCard item={item} deadline={nextDeadline(item)} compact />} />
          )}
        </>
      )}
      {/* 학생이 바뀌면 대화를 새로 시작 */}
      <ChatLauncher key={studentId ?? ""} studentId={studentId} entry="calendar" onJudgeChanged={() => studentId && refreshStudentList(studentId)} />
    </Layout>
  );
}
