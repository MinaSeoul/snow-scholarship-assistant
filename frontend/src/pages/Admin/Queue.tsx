import { ChevronDown, ChevronRight, RotateCcw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { adminApi, type AdminListQuery, type AdminListResponse } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { PageHeader } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { Pagination } from "@/components/common/Pagination";
import { formatStamp } from "@/lib/admin/format";
import { errorMessage, REVIEW_STATE_HINTS, REVIEW_STATE_LABELS, type ReviewState } from "@/lib/admin/store";
import { SOURCE_LABELS } from "@/lib/constants";
import { formatDeadline } from "@/lib/format";
import { cn } from "@/lib/utils";

type Tab = "all" | ReviewState;
// 처리할 일이 많은 순서: 미검수 → 변경됨 → 확인 필요 → 승인
const STATE_ORDER: ReviewState[] = ["pending", "changed", "needs_check", "approved"];
/** 한 페이지에 보여 줄 공고 수 */
const PAGE_SIZE = 20;
type SourceFilter = "all" | keyof typeof SOURCE_LABELS;

/** 대기열 조건은 주소(?state=&source=&q=&page=)에 둔다 → 공고를 고쳤다가 뒤로 와도 그대로 */
function readParams(params: URLSearchParams) {
  const state = params.get("state");
  const source = params.get("source");
  const page = Number(params.get("page"));
  return {
    tab: (STATE_ORDER.includes(state as ReviewState) ? state : "all") as Tab,
    source: (source === "internal" || source === "external" ? source : "all") as SourceFilter,
    q: params.get("q") ?? "",
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}
type QueueParams = ReturnType<typeof readParams>;

function writeParams(list: QueueParams): URLSearchParams {
  const params = new URLSearchParams();
  if (list.tab !== "all") params.set("state", list.tab);
  if (list.source !== "all") params.set("source", list.source);
  if (list.q.trim()) params.set("q", list.q.trim());
  if (list.page > 1) params.set("page", String(list.page));
  return params;
}

function toQuery(list: QueueParams): AdminListQuery {
  return {
    state: list.tab === "all" ? undefined : list.tab,
    source: list.source === "all" ? undefined : list.source,
    q: list.q.trim() || undefined,
    page: list.page,
    size: PAGE_SIZE,
  };
}

export default function AdminQueuePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryKey = searchParams.toString();
  const params = useMemo(() => readParams(new URLSearchParams(queryKey)), [queryKey]);
  const { tab, source, page } = params;
  const [data, setData] = useState<AdminListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);

  /** 조건을 바꾸면 1페이지부터, 페이지만 바꾸면 기록을 남겨 뒤로 가기로 돌아올 수 있게 */
  const update = useCallback(
    (change: Partial<QueueParams>) => {
      const pageOnly = Object.keys(change).every((key) => key === "page");
      setSearchParams(writeParams({ ...params, page: 1, ...change }), { replace: !pageOnly });
    },
    [params, setSearchParams],
  );
  const setTab = (value: Tab) => update({ tab: value });
  const setSource = (value: SourceFilter) => update({ source: value });
  function goToPage(next: number) {
    update({ page: next });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // 검색어는 입력이 멈춘 뒤 0.3초 후에 서버로 보낸다
  const [query, setQuery] = useState(params.q);
  useEffect(() => setQuery((current) => (current.trim() === params.q ? current : params.q)), [params.q]);
  useEffect(() => {
    if (query.trim() === params.q.trim()) return;
    const timer = window.setTimeout(() => update({ q: query }), 300);
    return () => window.clearTimeout(timer);
  }, [query, params.q, update]);

  // 빠르게 페이지를 넘길 때 늦게 온 이전 응답이 화면을 덮지 않도록 마지막 요청만 반영한다
  const requestId = useRef(0);
  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const next = await adminApi.list(toQuery(params));
      if (id !== requestId.current) return;
      setData(next);
      // 마지막 페이지보다 큰 번호로 들어오면 서버가 마지막 페이지를 보내 준다 → 주소도 맞춘다
      if (next.page && next.page !== params.page) {
        setSearchParams(writeParams({ ...params, page: next.page }), { replace: true });
      }
    } catch (e) {
      if (id !== requestId.current) return;
      setError(errorMessage(e, "공고 목록을 불러오지 못했어요."));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [params, setSearchParams]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const items = data?.items ?? null;
  const shown = items ?? [];
  const counts = data?.filtered_counts;
  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: "all", label: "전체", n: STATE_ORDER.reduce((sum, state) => sum + (counts?.[state] ?? 0), 0) },
    ...STATE_ORDER.map((state) => ({ key: state, label: REVIEW_STATE_LABELS[state], n: counts?.[state] ?? 0 })),
  ];
  const failedJobs = data?.notification_jobs.failed ?? 0;

  async function retryNotifications() {
    try {
      const res = await adminApi.retryNotifications();
      setRetryNotice(`알림 작업을 다시 처리했어요. 새 알림 ${res.notifications}건, 실패 ${res.failed}건`);
      void reload();
    } catch (e) {
      setRetryNotice(errorMessage(e, "알림 작업을 다시 처리하지 못했어요."));
    }
  }

  return (
    <AdminLayout>
      <PageHeader
        eyebrow="ADMIN · REVIEW QUEUE"
        title="공고 검수 대기열"
        description="승인한 공고만 학생 화면과 챗봇에 보여요. 고친 내용은 다시 승인해야 학생에게 반영돼요."
        action={
          failedJobs > 0 ? (
            <button
              type="button"
              onClick={() => void retryNotifications()}
              title="승인한 변경을 학생 알림으로 만들지 못한 작업이 있어요"
              className="inline-flex items-center gap-1.5 rounded-full border border-check-line bg-check-soft px-3 py-1.5 text-xs font-semibold text-check hover:brightness-95"
            >
              <RotateCcw className="h-3.5 w-3.5" />실패한 알림 {failedJobs}건 다시 보내기
            </button>
          ) : undefined
        }
      />
      {retryNotice && <p role="status" className="mb-3 text-xs font-semibold text-brand">{retryNotice}</p>}

      {!items && !error && loading && <Loading label="공고 목록을 불러오고 있어요." />}
      {error && <EmptyState title="공고 목록을 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void reload()} />}

      {items && !error && (
        <div aria-busy={loading} className={cn("transition-opacity", loading && "opacity-60")}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="검수 상태 필터">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={tab === t.key}
                  title={t.key === "all" ? undefined : REVIEW_STATE_HINTS[t.key]}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-bold transition-colors",
                    tab === t.key ? "border-primary bg-primary text-white" : "bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {t.label} <span className="ml-1 opacity-80">{t.n}</span>
                </button>
              ))}
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative">
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as SourceFilter)}
                aria-label="교내·교외 필터"
                className={cn(
                  "h-9 cursor-pointer appearance-none rounded-full border bg-white pl-3.5 pr-9 text-sm font-semibold transition-colors hover:bg-slate-50",
                  source === "all" ? "text-slate-600" : "border-slate-500 bg-slate-100 text-slate-900",
                )}
              >
                <option value="all">교내·교외 전체</option>
                <option value="internal">{SOURCE_LABELS.internal}</option>
                <option value="external">{SOURCE_LABELS.external}</option>
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            </div>
            <label className="flex h-9 w-full items-center gap-2 rounded-full border bg-white px-3 sm:w-72">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="공고명·ID 검색"
                aria-label="공고 검색"
                maxLength={100}
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>
            </div>
          </div>

          {tab !== "all" && <p className="mb-3 text-xs text-slate-500">{REVIEW_STATE_HINTS[tab]}</p>}
          <p role="status" className="mb-3 text-sm font-semibold text-slate-600">
            공고 {data?.total ?? 0}건
            {(data?.total_pages ?? 1) > 1 && (
              <span className="ml-1.5 font-medium text-slate-400">({data?.page}/{data?.total_pages}페이지)</span>
            )}
          </p>

          {shown.length === 0 ? (
            <EmptyState title="해당하는 공고가 없어요" description="다른 상태나 검색어로 찾아보세요." />
          ) : (
            <ul className="surface divide-y overflow-hidden">
              {shown.map((s) => {
                const deadline = formatDeadline(s.deadline_school ?? s.deadline_foundation);
                return (
                  <li key={s.scholarship_id}>
                    <Link to={`/admin/scholarships/${encodeURIComponent(s.scholarship_id)}`} className="flex items-center gap-4 px-4 py-3.5 hover:bg-slate-50 sm:px-5">
                      <ReviewStateBadge state={s.state} className="w-[5.5rem] justify-center" />
                      <div className="min-w-0 flex-1">
                        <p className="text-wrap-ko truncate font-bold text-slate-900">{s.name}</p>
                        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                          <span>{s.scholarship_id}</span>
                          <span>{SOURCE_LABELS[s.source]}</span>
                          {s.has_draft && <span className="font-semibold text-check">승인 전 수정본 있음</span>}
                          {deadline && <span>마감 {deadline}</span>}
                        </p>
                      </div>
                      <div className="hidden shrink-0 text-right text-xs text-slate-500 sm:block">
                        <p>마지막 확인</p>
                        <p className="font-semibold text-slate-700">{formatStamp(s.last_verified_at)}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          <Pagination page={data?.page ?? page} totalPages={data?.total_pages ?? 1} onChange={goToPage} className="mt-6" />
        </div>
      )}
    </AdminLayout>
  );
}
