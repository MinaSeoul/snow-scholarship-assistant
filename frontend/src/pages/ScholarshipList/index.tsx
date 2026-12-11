import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ApiError,
  scholarshipApi,
  type ScholarshipListItem,
  type ScholarshipListQuery,
  type ScholarshipListResponse,
} from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { ListItemCard } from "@/components/common/ListItemCard";
import { Pagination } from "@/components/common/Pagination";
import { RecommendedScholarships } from "@/components/common/RecommendedScholarships";
import { SearchBox } from "@/components/common/SearchBox";
import { ViewToggle } from "@/components/common/ViewToggle";
import {
  CATEGORIES,
  CategoryFilter,
  FILTER_BUTTON,
  NEUTRAL_OFF,
  RegularSemesterNote,
  TAB_OFF,
  type Category,
} from "@/components/common/ListFilters";
import { FILTER_GRID, FILTER_SEARCH, FilterSelect, QueueFilters, readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { nextDeadline } from "@/lib/deadline";
import { STATUS_LABELS, STATUS_ORDER, isStatusVisible, type ScholarshipStatus } from "@/lib/constants";
import { checkProgress, readChecks, type CheckProgress } from "@/lib/selfCheck";
import { cn } from "@/lib/utils";
import { useStudent } from "@/hooks/useStudent";

type ExportState = "idle" | "working" | "copied" | "downloaded" | "error";

const EXPORT_LABELS: Record<ExportState, string> = {
  idle: "Markdown으로 복사",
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

function toQuery(list: ListParams): ScholarshipListQuery {
  return {
    q: list.q || undefined,
    status: list.filter === "all" ? undefined : list.filter,
    source: list.source === "all" ? undefined : list.source,
    category: list.category ?? undefined,
    period: list.period === "all" ? undefined : list.period,
    sort: list.sortOrder,
    page: list.page,
    size: PAGE_SIZE,
  };
}


const STATUS_TAB: Record<Filter, { on: string; dot?: string }> = {
  all: { on: "border-primary bg-primary text-white" },
  eligible: { on: "border-eligible-solid bg-eligible-soft text-eligible", dot: "bg-eligible-solid" },
  needs_check: { on: "border-check-solid bg-check-soft text-check", dot: "bg-check-solid" },
  ineligible: { on: "border-ineligible-solid bg-ineligible-soft text-ineligible", dot: "bg-ineligible-solid" },
};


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

  // 빠르게 페이지를 넘길 때 늦게 온 이전 응답이 화면을 덮지 않도록 마지막 요청만 반영한다
  const requestId = useRef(0);
  const load = useCallback(async () => {
    if (!studentId) return;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const next = await scholarshipApi.list(studentId, toQuery(params));
      if (id !== requestId.current) return;
      setData(next);
      // 마지막 페이지보다 큰 번호로 들어오면 서버가 마지막 페이지를 보내 준다 → 주소도 맞춘다
      if (next.page && next.page !== params.page) {
        setSearchParams(writeParams({ ...params, page: next.page }), { replace: true });
      }
    } catch (e) {
      if (id !== requestId.current) return;
      setData(null);
      setError(e instanceof ApiError ? e.message : "장학 리스트를 불러오지 못했습니다.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [studentId, params, setSearchParams]);

  useEffect(() => {
    void load();
  }, [load]);

  // 상세 화면에서 체크한 본인 확인 (이 브라우저에 저장된 값)
  const selfChecks = useMemo(() => {
    const result = new Map<string, CheckProgress>();
    if (!studentId || !data) return result;
    for (const item of data.items) {
      if (item.status !== "needs_check") continue;
      result.set(item.scholarship_id, checkProgress(item.check_items ?? [], readChecks(studentId, item.scholarship_id)));
    }
    return result;
  }, [data, studentId]);
  const isSelfConfirmed = (item: ScholarshipListItem) => selfChecks.get(item.scholarship_id)?.complete ?? false;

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

  // 장학팀이 승인한 공고만 서버가 보내 준다. 필터·정렬·페이지 나누기는 서버(/list)가 한다
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.total_pages ?? 1;
  const currentPage = data?.page ?? page;
  const categories = CATEGORIES.filter((option) => (data?.categories ?? []).includes(option));
  const noScholarships = Object.values(data?.counts ?? {}).reduce((sum, n) => sum + n, 0) === 0;
  const shown = items.map((item) => ({ item, deadline: nextDeadline(item) }));
  if (sortOrder === "recommended") {
    // 서버 순서(상태 → 마감 여부 → …)는 그대로 두고, 같은 칸 안에서 본인 확인을 마친 공고만 위로 올린다
    // (본인 확인은 이 브라우저에만 저장돼서 서버가 모른다 → 지금 페이지 안에서만 올린다)
    const rank = (item: ScholarshipListItem) => STATUS_ORDER.indexOf(item.status as ScholarshipStatus);
    shown.sort((a, b) =>
      rank(a.item) - rank(b.item)
      || Number(a.item.closed) - Number(b.item.closed)
      || Number(isSelfConfirmed(b.item)) - Number(isSelfConfirmed(a.item)),
    );
  }
  const counts = data?.filtered_counts ?? {};
  const tabs: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "전체", n: STATUS_ORDER.reduce((sum, s) => sum + (counts[s] ?? 0), 0) },
    ...STATUS_ORDER.filter((s) => isStatusVisible(s, counts[s] ?? 0)).map((s) => ({ key: s, label: STATUS_LABELS[s], n: counts[s] ?? 0 })),
  ];

  return (
    <Layout>
      <PageTitle
        eyebrow="MY SCHOLARSHIPS"
        title="내 맞춤 장학 리스트"
        description="내 학적·성적·소득 정보로 판정한 장학 공고예요."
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

      {!error && data && studentId && <RecommendedScholarships studentId={studentId} />}

      {loading && !data && <Loading label="맞춤 장학금을 찾고 있어요." />}

      {!loading && error && (
        <EmptyState title="리스트를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      )}

      {!error && data && (
        <>
        <div className={FILTER_GRID}>
          <div className="flex flex-wrap gap-1.5 sm:col-span-2 lg:col-span-1" role="group" aria-label="판정 상태 필터">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={filter === tab.key}
                  onClick={() => setFilter(tab.key)}
                  className={cn(
                    FILTER_BUTTON,
                    "inline-flex h-9 items-center gap-1.5",
                    filter === tab.key ? STATUS_TAB[tab.key].on : TAB_OFF,
                  )}
                >
                  {STATUS_TAB[tab.key].dot && <span aria-hidden className={cn("h-2 w-2 rounded-full", STATUS_TAB[tab.key].dot)} />}
                  {tab.label} <span className="opacity-80">{tab.n}</span>
                </button>
              ))}
          </div>
          <SearchBox value={q} onSearch={setQuery} placeholder="공고명·기관명 검색" label="장학 공고명·기관명 검색" className={FILTER_SEARCH} />
          <div className="flex min-w-0 overflow-x-auto sm:col-span-2 lg:col-span-1">
            <CategoryFilter options={categories} value={category} onChange={setCategory} />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-start-2 sm:justify-end">
            <QueueFilters source={source} period={period} onSource={setSource} onPeriod={setPeriod} />
            <FilterSelect label="장학 공고 정렬" value={sortOrder} options={SORTS} onChange={setSortOrder} />
          </div>
          <p role="status" className="text-sm font-semibold text-slate-600">
            {q ? <>&lsquo;{q}&rsquo; 검색 결과 {total}건</> : <>장학 공고 {total}건</>}
            {totalPages > 1 && <span className="ml-1.5 font-medium text-slate-400">({currentPage}/{totalPages}페이지)</span>}
          </p>
          <div className="flex items-center sm:justify-end">
              <button
                type="button"
                onClick={() => void exportMarkdown()}
                disabled={exportState === "working"}
                title="마감 전 후보 장학금과 준비 서류를 Markdown으로 복사해요. 노션 등에 붙여 넣을 수 있어요."
                className={cn(
                  FILTER_BUTTON,
                  "inline-flex h-9 items-center gap-1.5 disabled:cursor-wait disabled:opacity-60",
                  exportState === "error"
                    ? "border-ineligible-line bg-white text-ineligible"
                    : exportState === "copied" || exportState === "downloaded"
                      ? "border-eligible-line bg-eligible-soft text-eligible"
                      : NEUTRAL_OFF,
                )}
              >
                {exportState === "copied" || exportState === "downloaded" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {EXPORT_LABELS[exportState]}
              </button>
              <span role="status" className="sr-only">
                {exportState === "idle" || exportState === "working" ? "" : EXPORT_MESSAGES[exportState]}
              </span>
          </div>
        </div>
        <div aria-busy={loading} className={cn("transition-opacity", loading && "pointer-events-none opacity-60")}>
          {shown.some(({ item }) => item.source === "internal") && <RegularSemesterNote />}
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
                description={noScholarships ? "아직 등록된 장학 공고가 없어요." : "선택한 조건에 맞는 공고가 없어요."}
                actionLabel={noScholarships ? undefined : "필터 초기화"}
                onAction={noScholarships ? undefined : resetFilters}
              />
            )
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {shown.map(({ item, deadline }) => (
                <ListItemCard key={item.scholarship_id} item={item} deadline={deadline} progress={selfChecks.get(item.scholarship_id)} />
              ))}
            </div>
          )}

          <Pagination page={currentPage} totalPages={totalPages} onChange={goToPage} className="mt-6" />

          <p className="mt-6 text-xs text-slate-400">
            자격 판정은 공고 조건과 가상 포털 정보를 코드로 비교한 결과이며, 지원 전 공고 원문을 꼭 확인해 주세요.
          </p>
        </div>
        </>
      )}
      {/* 학생이 바뀌면 대화를 새로 시작 */}
      <ChatLauncher key={studentId ?? ""} studentId={studentId} entry="list" />
    </Layout>
  );
}
