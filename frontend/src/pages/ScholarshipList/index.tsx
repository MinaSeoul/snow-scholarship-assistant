import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ApiError,
  scholarshipApi,
  type ScholarshipListQuery,
  type ScholarshipListResponse,
} from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { refreshStudentList } from "@/lib/notifications";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { ListItemCard } from "@/components/common/ListItemCard";
import { Pagination } from "@/components/common/Pagination";
import { ViewToggle } from "@/components/common/ViewToggle";
import { CATEGORIES, CategoryTabs, RegularSemesterNote, type Category } from "@/components/common/ListFilters";
import { FilterPanel, LIST_AREA, ResultBar, StatusFilterChips } from "@/components/common/FilterPanel";
import { FilterSelect, readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { nextDeadline } from "@/lib/deadline";
import { STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useStudent } from "@/hooks/useStudent";

type ExportState = "idle" | "working" | "copied" | "downloaded" | "error";

const EXPORT_LABELS: Record<ExportState, string> = {
  idle: "지원 목록 복사",
  working: "만드는 중…",
  copied: "복사했어요",
  downloaded: ".md 파일로 저장했어요",
  error: "다시 시도해 주세요",
};

const EXPORT_MESSAGES: Record<Exclude<ExportState, "idle" | "working">, string> = {
  copied: "복사했어요. 노션 등에 붙여 넣으세요.",
  downloaded: "클립보드 복사가 막혀 있어 .md 파일로 내려받았어요.",
  error: "내보내지 못했어요. 잠시 후 다시 시도해 주세요.",
};

function downloadMarkdown(markdown: string, filename: string) {
  const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type SortOrder = "recommended" | "deadline";
const SORTS: [SortOrder, string][] = [["recommended", "추천순"], ["deadline", "마감 임박순"]];

type Filter = "all" | ScholarshipStatus;

/** 한 페이지에 보여 줄 공고 수 */
const PAGE_SIZE = 10;

/** 목록 조건은 주소(?q=&status=&source=&category=&period=&sort=&page=)에 둔다 → 상세에 갔다가 뒤로 와도 그대로 */
type ListParams = {
  q: string;
  filter: Filter;
  source: SourceFilter;
  category: Category | null;
  period: PeriodFilter;
  sortOrder: SortOrder;
  page: number;
};

function readParams(params: URLSearchParams): ListParams {
  const status = params.get("status");
  const category = params.get("category");
  const page = Number(params.get("page"));
  return {
    q: (params.get("q") ?? "").trim(),
    filter: STATUS_ORDER.includes(status as ScholarshipStatus) ? (status as ScholarshipStatus) : "all",
    source: readSource(params.get("source")),
    category: CATEGORIES.includes(category as Category) ? (category as Category) : null,
    period: params.get("closed") === "exclude" ? "open" : readPeriod(params.get("period")),
    sortOrder: params.get("sort") === "deadline" ? "deadline" : "recommended",
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

function writeParams(list: ListParams): URLSearchParams {
  const params = new URLSearchParams();
  if (list.q) params.set("q", list.q);
  if (list.filter !== "all") params.set("status", list.filter);
  if (list.source !== "all") params.set("source", list.source);
  if (list.category) params.set("category", list.category);
  if (list.period !== "all") params.set("period", list.period);
  if (list.sortOrder !== "recommended") params.set("sort", list.sortOrder);
  if (list.page > 1) params.set("page", String(list.page));
  return params;
}

function toQuery(list: Pick<ListParams, "q" | "source" | "category" | "period" | "sortOrder">): ScholarshipListQuery {
  return {
    q: list.q || undefined,
    source: list.source === "all" ? undefined : list.source,
    category: list.category ?? undefined,
    period: list.period === "all" ? undefined : list.period,
    sort: list.sortOrder,
  };
}


export default function ScholarshipListPage() {
  const { studentId } = useStudent();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryKey = searchParams.toString();
  const params = useMemo(() => readParams(new URLSearchParams(queryKey)), [queryKey]);
  const { q, filter, source, category, period, sortOrder, page } = params;
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  /** 조건을 바꾸면 1페이지부터, 페이지만 바꾸면 기록을 남겨 뒤로 가기로 돌아올 수 있게 */
  function update(change: Partial<ListParams>) {
    const pageOnly = Object.keys(change).every((key) => key === "page");
    setSearchParams(writeParams({ ...params, page: 1, ...change }), { replace: !pageOnly });
  }
  // 검색어를 바꾸면 1페이지부터 (update가 page를 1로 되돌린다)
  const setQuery = (value: string) => update({ q: value });
  const setFilter = (value: Filter) => update({ filter: value });
  const setSource = (value: SourceFilter) => update({ source: value });
  const setCategory = (value: Category | null) => update({ category: value });
  const setPeriod = (value: PeriodFilter) => update({ period: value });
  const setSortOrder = (value: SortOrder) => update({ sortOrder: value });
  function goToPage(next: number) {
    update({ page: next });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function resetFilters() {
    setSearchParams(new URLSearchParams(), { replace: true });
  }

  // 빠르게 조건을 바꿀 때 늦게 온 이전 응답이 화면을 덮지 않도록 마지막 요청만 반영한다
  const requestId = useRef(0);
  const query = useMemo(() => toQuery({ q, source, category, period, sortOrder }), [q, source, category, period, sortOrder]);
  const load = useCallback(async () => {
    if (!studentId) return;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const next = await scholarshipApi.list(studentId, query);
      if (id !== requestId.current) return;
      setData(next);
    } catch (e) {
      if (id !== requestId.current) return;
      setData(null);
      setError(e instanceof ApiError ? e.message : "장학 리스트를 불러오지 못했습니다.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [studentId, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const [exportState, setExportState] = useState<ExportState>("idle");
  const exportTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(exportTimer.current), []);
  async function exportMarkdown() {
    if (!studentId) return;
    window.clearTimeout(exportTimer.current);
    setExportState("working");
    let next: ExportState;
    try {
      const { markdown } = await scholarshipApi.exportMarkdown(studentId);
      try {
        await navigator.clipboard.writeText(markdown);
        next = "copied";
      } catch {
        downloadMarkdown(markdown, `ssa-scholarships-${studentId}.md`);
        next = "downloaded";
      }
    } catch {
      next = "error";
    }
    setExportState(next);
    exportTimer.current = window.setTimeout(() => setExportState("idle"), 5000);
  }

  const all = useMemo(() => [...(data?.items ?? [])], [data]);
  const matching = filter === "all" ? [...all] : all.filter((item) => item.status === filter);
  if (sortOrder === "recommended") {
    matching.sort((a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
      || Number(a.closed) - Number(b.closed),
    );
  }
  const total = matching.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const items = matching.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const categories = CATEGORIES.filter((option) => (data?.categories ?? []).includes(option));
  const noScholarships = Object.values(data?.counts ?? {}).reduce((sum, n) => sum + n, 0) === 0;
  const shown = items.map((item) => ({ item, deadline: nextDeadline(item) }));
  const statusCounts = Object.fromEntries(
    STATUS_ORDER.map((s) => [s, all.filter((item) => item.status === s).length]),
  ) as Record<ScholarshipStatus, number>;

  return (
    <Layout>
      <PageTitle
        eyebrow="MY SCHOLARSHIPS"
        title="내 맞춤 장학 리스트"
        description="내 장학 프로필에 맞춰 판정한 공고예요."
        action={<ViewToggle current="list" listHref="/scholarships" calendarHref="/calendar" />}
      />

      {!loading && !error && (data?.warnings ?? []).length > 0 && (
        <details className="mb-5 rounded-xl border border-check-line bg-check-soft p-4 text-sm text-check">
          <summary className="cursor-pointer font-bold">
            일부 공고({data?.warnings?.length}건)를 불러오지 못했어요
          </summary>
          <ul className="mt-2 list-disc pl-5 text-xs leading-5">
            {data?.warnings?.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </details>
      )}

      {loading && !data && <Loading label="맞춤 장학금을 찾고 있어요." />}

      {!loading && error && (
        <EmptyState title="리스트를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      )}

      {!error && data && (
        <>
        <FilterPanel
          tabs={
            // 판정 버튼(왼쪽)과 장학 유형(오른쪽 끝)을 한 줄에
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-4 sm:px-6">
              <StatusFilterChips counts={statusCounts} total={all.length} value={filter} onChange={setFilter} />
              <div className="flex min-w-0 items-center gap-3 sm:ml-auto">
                <span className="shrink-0 text-sm text-slate-500" aria-hidden>장학 유형</span>
                <div className="min-w-0 overflow-x-auto">
                  <CategoryTabs options={categories} value={category} onChange={setCategory} />
                </div>
              </div>
            </div>
          }
          search={{ value: q, onSearch: setQuery }}
          filters={{ source, period, onSource: setSource, onPeriod: setPeriod }}
        />
        <ResultBar total={total} query={q}>
              <FilterSelect label="장학 공고 정렬" value={sortOrder} options={SORTS} onChange={setSortOrder} className="rounded-md border-0 bg-transparent pl-0 font-medium [field-sizing:content] !bg-[position:right_0.125rem_center] !pr-5" />
              <span aria-hidden className="h-4 w-px bg-line" />
              <button
                type="button"
                onClick={() => void exportMarkdown()}
                disabled={exportState === "working"}
                title="마감 전 후보 장학금과 준비 서류를 Markdown으로 복사해요. 노션 등에 붙여 넣을 수 있어요."
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300 disabled:cursor-wait disabled:opacity-60",
                  exportState === "error"
                    ? "text-ineligible"
                    : exportState === "copied" || exportState === "downloaded"
                      ? "text-eligible"
                      : "text-slate-600 hover:text-primary",
                )}
              >
                {exportState === "copied" || exportState === "downloaded" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {EXPORT_LABELS[exportState]}
              </button>
              <span role="status" className="sr-only">
                {exportState === "idle" || exportState === "working" ? "" : EXPORT_MESSAGES[exportState]}
              </span>
        </ResultBar>
        <div aria-busy={loading} className={cn(LIST_AREA, loading && "pointer-events-none opacity-60")}>
          {studentId && <RegularSemesterNote key={studentId} studentId={studentId} />}
          {shown.length === 0 ? (
            q && !noScholarships ? (
              <EmptyState
                title="검색 결과가 없어요"
                description={`공고명이나 기관명에 ‘${q}’이(가) 들어간 공고가 없어요. 다른 검색어로 찾아보거나 다른 조건을 풀어 보세요.`}
                actionLabel="검색어 지우기"
                onAction={() => setQuery("")}
              />
            ) : (
              <EmptyState
                title="해당하는 장학금이 없어요"
                description={noScholarships ? "아직 등록된 장학 공고가 없어요." : filter === "eligible" ? "상세 화면에서 직접 확인할 조건을 버튼으로 모두 확인하면 여기에 모여요." : "선택한 조건에 맞는 공고가 없어요."}
                actionLabel={noScholarships ? undefined : "필터 초기화"}
                onAction={noScholarships ? undefined : resetFilters}
              />
            )
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {shown.map(({ item, deadline }) => (
                <ListItemCard key={item.scholarship_id} item={item} deadline={deadline} />
              ))}
            </div>
          )}

          <Pagination page={currentPage} totalPages={totalPages} onChange={goToPage} className="mt-6" />
        </div>
        </>
      )}
      {/* 학생이 바뀌면 대화를 새로 시작 */}
      <ChatLauncher
        key={studentId ?? ""}
        studentId={studentId}
        entry="list"
        onJudgeChanged={() => {
          if (!studentId) return;
          refreshStudentList(studentId);
          void load();
        }}
      />
    </Layout>
  );
}
