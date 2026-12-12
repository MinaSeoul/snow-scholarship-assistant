import { SectionTitle } from "@/components/common/SectionTitle";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, scholarshipApi, type ScholarshipListResponse } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { ListItemCard } from "@/components/common/ListItemCard";
import { ViewToggle } from "@/components/common/ViewToggle";
import { FilterPanel, StatusTabs } from "@/components/common/FilterPanel";
import { Loading } from "@/components/common/Loading";
import { Pagination } from "@/components/common/Pagination";
import { deadlineRank, nextDeadline } from "@/lib/deadline";
import { useScraps } from "@/lib/scraps";
import { useApplications } from "@/lib/applications";
import { StartApplicationDialog } from "@/components/common/StartApplicationDialog";
import { countByStatus, useListFilters } from "@/hooks/useListFilters";
import { useStudent } from "@/hooks/useStudent";

const PAGE_SIZE = 10;

export default function SavedPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { studentId } = useStudent();
  const { scraps, loading: scrapsLoading, error: scrapsError, actionError, reload: reloadScraps } = useScraps(studentId);
  const { isBusy } = useApplications(studentId);
  const [starting, setStarting] = useState<{ id: string; name: string } | null>(null);
  const { status, matches, searching, searchFailed, setStatus, clearSearch, reset, search, filters, categoryFor } = useListFilters(studentId);
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      setData(await scholarshipApi.list(studentId));
    } catch (e) {
      setData(null);
      setError(e instanceof ApiError ? e.message : "관심 공고를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const busy = loading || scrapsLoading;
  const failure = error ?? scrapsError;
  const retry = () => {
    void load();
    void reloadScraps();
  };

  const { saved, missing } = useMemo(() => {
    const byId = new Map((data?.items ?? []).map((item) => [item.scholarship_id, item]));
    const saved = scraps.flatMap((scrap) => {
      const item = byId.get(scrap.scholarship_id);
      return item ? [{ item, deadline: nextDeadline(item) }] : [];
    });
    saved.sort((a, b) => deadlineRank(a.item, a.deadline) - deadlineRank(b.item, b.deadline));
    return {
      saved,
      // 저장했지만 지금 리스트에 없는 공고 (내려갔거나 검수 중)
      missing: data ? scraps.length - saved.length : 0,
    };
  }, [data, scraps]);

  const base = saved.filter(({ item }) => matches(item));
  const shown = base.filter(({ item }) => status === "all" || item.status === status);
  const open = shown.filter(({ item }) => !item.closed);
  const closed = shown.filter(({ item }) => item.closed);
  const total = open.length + closed.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requested = Number(searchParams.get("page"));
  const page = Number.isInteger(requested) && requested >= 1 ? Math.min(requested, totalPages) : 1;
  const start = (page - 1) * PAGE_SIZE;
  const end = start + PAGE_SIZE;
  const openItems = open.slice(start, end);
  const closedItems = closed.slice(Math.max(0, start - open.length), Math.max(0, end - open.length));

  function goToPage(next: number) {
    const params = new URLSearchParams(searchParams);
    if (next > 1) params.set("page", String(next));
    else params.delete("page");
    setSearchParams(params);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const renderGrid = (rows: typeof open) => (
    <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
      {rows.map(({ item, deadline }) => (
        <ListItemCard
          key={item.scholarship_id}
          item={item}
          deadline={deadline}
          footer={
            !item.closed && (
              <div className="flex justify-end border-t border-purple-100 pt-2">
                <button
                  type="button"
                  disabled={isBusy(item.scholarship_id)}
                  onClick={() => setStarting({ id: item.scholarship_id, name: item.name })}
                  title="나의 장학금으로 옮겨 서류와 지원서를 준비해요"
                  className="-mb-1 -mr-2 inline-flex h-9 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary transition-colors hover:bg-purple-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
                >
                  지원 준비 시작
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )
          }
        />
      ))}
    </div>
  );

  return (
    <Layout>
      <PageTitle
        eyebrow="SAVED SCHOLARSHIPS"
        title="내 관심 공고"
        description="저장한 공고를 마감이 가까운 순서로 모아 보여 드려요. 지원하기로 정한 공고는 「지원 준비 시작」을 누르면 나의 장학금으로 옮겨 가요."
        action={<ViewToggle current="list" group="saved" />}
      />

      {actionError && (
        <p role="alert" className="mb-4 rounded-lg border border-ineligible-line bg-ineligible-soft px-4 py-2.5 text-sm text-ineligible">
          {actionError}
        </p>
      )}

      {busy && <Loading label="관심 공고를 불러오고 있어요." />}

      {!busy && failure && (
        <EmptyState title="관심 공고를 불러오지 못했어요" description={failure} actionLabel="다시 불러오기" onAction={retry} />
      )}

      {!busy && !failure && data && (
        saved.length === 0 ? (
          <EmptyState
            title="아직 저장한 공고가 없어요"
            description="리스트나 상세 화면에서 책갈피 버튼을 누르면 여기에 모여요."
            actionLabel="내 맞춤 장학금 보기"
            onAction={() => navigate("/scholarships")}
          />
        ) : (
          <>
          <FilterPanel
            tabs={<StatusTabs counts={countByStatus(base.map(({ item }) => item))} total={base.length} value={status} onChange={setStatus} />}
            search={search}
            filters={filters}
            category={categoryFor(saved.map(({ item }) => item))}
          />
          {searching ? (
            <Loading label="공고를 찾고 있어요." />
          ) : searchFailed ? (
            <EmptyState title="공고를 검색하지 못했어요" description="잠시 후 다시 검색해 주세요." actionLabel="검색어 지우기" onAction={clearSearch} />
          ) : total === 0 ? (
            <EmptyState title="해당하는 공고가 없어요" description="선택한 조건에 맞는 관심 공고가 없어요." actionLabel="필터 초기화" onAction={reset} />
          ) : (
          <div className="space-y-8">
            {openItems.length > 0 && (
              <section aria-labelledby="saved-open">
                <SectionTitle id="saved-open" count={open.length} className="mb-3">마감 전</SectionTitle>
                {renderGrid(openItems)}
              </section>
            )}
            {closedItems.length > 0 && (
              <section aria-labelledby="saved-closed">
                <SectionTitle id="saved-closed" count={closed.length} className="mb-3">마감된 공고</SectionTitle>
                {renderGrid(closedItems)}
              </section>
            )}
            <Pagination page={page} totalPages={totalPages} onChange={goToPage} />
          </div>
          )}
          </>
        )
      )}

      {!busy && !failure && missing > 0 && (
        <p className="mt-6 text-xs text-slate-500">저장한 공고 중 {missing}건은 장학팀이 확인 중이거나 내려간 공고라 보여 드리지 못했어요.</p>
      )}
      {starting && (
        <StartApplicationDialog
          scholarshipId={starting.id}
          scholarshipName={starting.name}
          onStarted={() => navigate(`/prepare?scholarship_id=${encodeURIComponent(starting.id)}`)}
          onClose={() => setStarting(null)}
        />
      )}
    </Layout>
  );
}
