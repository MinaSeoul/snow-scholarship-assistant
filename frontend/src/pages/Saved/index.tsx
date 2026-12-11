import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ApiError, scholarshipApi, type ScholarshipListResponse } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { ListItemCard } from "@/components/common/ListItemCard";
import { AlertToggle } from "@/components/common/AlertToggle";
import { ViewToggle } from "@/components/common/ViewToggle";
import { LastYearSection } from "@/components/common/LastYearSection";
import { Loading } from "@/components/common/Loading";
import { deadlineRank, nextDeadline } from "@/lib/deadline";
import { useScraps } from "@/lib/scraps";
import { useApplications } from "@/lib/applications";
import { Button } from "@/components/ui/button";
import { checkProgress, readChecks } from "@/lib/selfCheck";
import { useStudent } from "@/hooks/useStudent";

export default function SavedPage() {
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const { scraps, loading: scrapsLoading, error: scrapsError, actionError, reload: reloadScraps } = useScraps(studentId);
  const { start, isBusy, actionError: applyError } = useApplications(studentId);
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

  const { open, closed, missing, visible } = useMemo(() => {
    const visible = data?.items ?? [];
    const byId = new Map(visible.map((item) => [item.scholarship_id, item]));
    const saved = scraps.flatMap((scrap) => {
      const item = byId.get(scrap.scholarship_id);
      return item ? [{ item, deadline: nextDeadline(item) }] : [];
    });
    saved.sort((a, b) => deadlineRank(a.item, a.deadline) - deadlineRank(b.item, b.deadline));
    return {
      open: saved.filter(({ item }) => !item.closed),
      closed: saved.filter(({ item }) => item.closed),
      // 저장했지만 지금 리스트에 없는 공고 (내려갔거나 검수 중)
      missing: data ? scraps.length - saved.length : 0,
      visible,
    };
  }, [data, scraps]);

  const progressOf = (id: string, checkItems: readonly string[] | null | undefined, status: string) =>
    studentId && status === "needs_check" ? checkProgress(checkItems ?? [], readChecks(studentId, id)) : undefined;

  const renderGrid = (rows: typeof open) => (
    <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
      {rows.map(({ item, deadline }) => (
        <ListItemCard
          key={item.scholarship_id}
          item={item}
          deadline={deadline}
          progress={progressOf(item.scholarship_id, item.check_items, item.status)}
          footer={
            !item.closed && (
              <div className="-mx-4 -mb-4 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:-mx-5 sm:-mb-5 sm:px-5">
                {item.rolling ? <span className="text-xs text-slate-500">상시 모집 공고예요</span> : <AlertToggle scholarshipId={item.scholarship_id} />}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy(item.scholarship_id)}
                  onClick={() => void start(item.scholarship_id)}
                  title="나의 장학금으로 옮겨 서류와 지원서를 준비해요"
                >
                  지원 준비 시작
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Button>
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
        action={<ViewToggle current="list" listHref="/saved" calendarHref="/calendar?scope=saved" />}
      />

      {(actionError || applyError) && (
        <p role="alert" className="mb-4 rounded-lg border border-ineligible-line bg-ineligible-soft px-4 py-2.5 text-sm text-ineligible">
          {actionError ?? applyError}
        </p>
      )}

      {busy && <Loading label="관심 공고를 불러오고 있어요." />}

      {!busy && failure && (
        <EmptyState title="관심 공고를 불러오지 못했어요" description={failure} actionLabel="다시 불러오기" onAction={retry} />
      )}

      {!busy && !failure && data && (
        open.length + closed.length === 0 ? (
          <EmptyState
            title="아직 저장한 공고가 없어요"
            description="리스트나 상세 화면에서 책갈피 버튼을 누르면 여기에 모여요."
            actionLabel="맞춤 리스트 보기"
            onAction={() => navigate("/scholarships")}
          />
        ) : (
          <div className="space-y-8">
            <section aria-labelledby="saved-open">
              <h2 id="saved-open" className="mb-3 text-sm font-bold text-slate-600">마감 전 {open.length}건</h2>
              {open.length > 0 ? renderGrid(open) : <p className="text-sm text-slate-500">마감 전인 관심 공고가 없어요.</p>}
            </section>
            {closed.length > 0 && (
              <section aria-labelledby="saved-closed">
                <h2 id="saved-closed" className="mb-3 text-sm font-bold text-slate-600">마감된 공고 {closed.length}건</h2>
                {renderGrid(closed)}
              </section>
            )}
          </div>
        )
      )}

      {!busy && !failure && missing > 0 && (
        <p className="mt-6 text-xs text-slate-500">저장한 공고 중 {missing}건은 장학팀이 확인 중이거나 내려간 공고라 보여 드리지 못했어요.</p>
      )}

      {!busy && !failure && data && <LastYearSection items={visible} />}
    </Layout>
  );
}
