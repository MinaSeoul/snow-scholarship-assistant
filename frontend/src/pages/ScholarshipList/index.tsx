import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, scholarshipApi, type ScholarshipListItem, type ScholarshipListResponse } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { ScholarshipCard } from "@/components/common/ScholarshipCard";
import { formatDeadline } from "@/lib/format";
import { SOURCE_LABELS, STATUS_LABELS, STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useStudent } from "@/hooks/useStudent";

type Filter = "all" | ScholarshipStatus;

function conditionNotes(item: ScholarshipListItem): string[] {
  const { met, total, waived } = item.summary;
  return [`조건 ${met}/${total - waived} 충족`];
}

export default function ScholarshipListPage() {
  const navigate = useNavigate();
  const { studentId, student } = useStudent();
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      setData(await scholarshipApi.list(studentId));
    } catch (e) {
      setData(null);
      setError(e instanceof ApiError ? e.message : "장학 리스트를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];
  const shown = filter === "all" ? items : items.filter((item) => item.status === filter);
  const count = (status: ScholarshipStatus) => data?.counts[status] ?? 0;
  const tabs: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "전체", n: items.length },
    ...STATUS_ORDER.map((s) => ({ key: s as Filter, label: STATUS_LABELS[s], n: count(s) })),
  ];

  return (
    <Layout>
      <header className="mb-7">
        <p className="eyebrow">MY SCHOLARSHIPS</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">내 맞춤 장학 리스트</h1>
      </header>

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

      {loading && <Loading label="맞춤 장학금을 찾고 있어요." />}

      {!loading && error && (
        <EmptyState title="리스트를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      )}

      {!loading && !error && data && (
        <>
          <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="판정 상태 필터">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                role="tab"
                aria-selected={filter === tab.key}
                onClick={() => setFilter(tab.key)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm font-bold transition-colors",
                  filter === tab.key ? "border-primary bg-primary text-white" : "bg-white text-slate-600 hover:bg-slate-50",
                )}
              >
                {tab.label} <span className="ml-1 opacity-80">{tab.n}</span>
              </button>
            ))}
          </div>

          <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500" aria-label="마감 색 안내">
            <span className="font-semibold text-slate-600">마감</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-urgent-solid" />3일 이내</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-soon-solid" />7일 이내</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-blue-700" />30일 이내</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full border border-blue-300 bg-white" />그 이후</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rolling-solid" />상시</span>
          </p>

          {shown.length === 0 ? (
            <EmptyState
              title="해당하는 장학금이 없어요"
              description={items.length === 0 ? "아직 등록된 장학 공고가 없어요." : "다른 탭에서 확인해 보세요."}
              actionLabel={filter === "all" ? undefined : "전체 보기"}
              onAction={filter === "all" ? undefined : () => setFilter("all")}
            />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {shown.map((item) => (
                <ScholarshipCard
                  key={item.scholarship_id}
                  id={item.scholarship_id}
                  name={item.name}
                  sourceLabel={SOURCE_LABELS[item.source]}
                  category={item.category}
                  amount={item.amount}
                  quota={item.quota}
                  rolling={item.rolling}
                  status={item.status}
                  dday={item.dday}
                  deadline={formatDeadline(item.deadline_school ?? item.deadline_foundation)}
                  isClosed={item.closed}
                  conditions={conditionNotes(item)}
                  checkCount={item.status === "needs_check" ? item.summary.to_check : null}
                  autoCleared={item.status === "needs_check" && item.summary.auto_cleared}
                />
              ))}
            </div>
          )}

          <p className="mt-6 text-xs text-slate-400">
            자격 판정은 공고 조건과 가상 포털 정보를 코드로 비교한 결과이며, 지원 전 공고 원문을 꼭 확인해 주세요.
          </p>
        </>
      )}
    </Layout>
  );
}
