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
type SortOrder = "recommended" | "deadline";

const CATEGORIES = ["성적", "생활", "유학", "근로", "활동", "기타"] as const;
const FILTER_BUTTON = "whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

function deadlineTime(deadline: string): number {
  if (deadline.length === 10) return Date.parse(`${deadline}T23:59:59.999+09:00`);
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(deadline) ? deadline : `${deadline}+09:00`);
}

function nextDeadline(item: ScholarshipListItem) {
  const school = item.dday_school;
  const foundation = item.dday_foundation;
  const openSchool = school && !school.closed ? school : null;
  const openFoundation = foundation && !foundation.closed ? foundation : null;
  if (!openSchool || !openFoundation) return openSchool ?? openFoundation;
  return deadlineTime(openSchool.deadline) <= deadlineTime(openFoundation.deadline) ? openSchool : openFoundation;
}

function deadlineRank(item: ScholarshipListItem, deadline: ReturnType<typeof nextDeadline>): number {
  if (item.closed) return Number.MAX_VALUE;
  if (item.rolling || !deadline) return Number.MAX_SAFE_INTEGER;
  return deadlineTime(deadline.deadline);
}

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
  const [category, setCategory] = useState<(typeof CATEGORIES)[number] | null>(null);
  const [excludeClosed, setExcludeClosed] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("recommended");

  function resetFilters() {
    setFilter("all");
    setCategory(null);
    setExcludeClosed(false);
    setSortOrder("recommended");
  }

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
  const categories = CATEGORIES.filter((option) => items.some((item) => item.category === option));
  const matching = items.filter((item) =>
    (category === null || item.category === category) && (!excludeClosed || !item.closed),
  );
  const shown = matching
    .filter((item) => filter === "all" || item.status === filter)
    .map((item) => ({ item, deadline: nextDeadline(item) }));
  if (sortOrder === "deadline") {
    shown.sort((a, b) => deadlineRank(a.item, a.deadline) - deadlineRank(b.item, b.deadline));
  }
  const tabs: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "전체", n: matching.length },
    ...STATUS_ORDER.map((s) => ({ key: s, label: STATUS_LABELS[s], n: matching.filter((item) => item.status === s).length })),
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
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 xl:justify-between">
            <div className="flex flex-wrap gap-2" role="group" aria-label="판정 상태 필터">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={filter === tab.key}
                  onClick={() => setFilter(tab.key)}
                  className={cn(
                    FILTER_BUTTON,
                    filter === tab.key ? "border-primary bg-primary text-white" : "bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {tab.label} <span className="ml-1 opacity-80">{tab.n}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="장학 유형 필터">
              {[null, ...categories].map((option) => (
                <button
                  key={option ?? "all"}
                  type="button"
                  aria-pressed={category === option}
                  onClick={() => setCategory(option)}
                  className={cn(
                    FILTER_BUTTON,
                    category === option ? "border-brand bg-brand-soft text-brand" : "border-brand-line bg-white text-brand hover:bg-brand-soft",
                  )}
                >
                  {option ?? "전체 유형"}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="마감 필터 및 정렬">
              <label className={cn(
                "inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-bold text-soon hover:bg-soon-soft",
                excludeClosed ? "border-soon bg-soon-soft" : "border-soon-line bg-white",
              )}>
                <input
                  type="checkbox"
                  checked={excludeClosed}
                  onChange={(event) => setExcludeClosed(event.target.checked)}
                  className="accent-soon"
                />
                마감 공고 제외
              </label>
              <select
                aria-label="장학 공고 정렬"
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value === "deadline" ? "deadline" : "recommended")}
                className={cn(
                  FILTER_BUTTON,
                  "cursor-pointer text-soon",
                  sortOrder === "deadline" ? "border-soon bg-soon-soft" : "border-soon-line bg-white",
                )}
              >
                <option value="recommended">추천순</option>
                <option value="deadline">마감 임박순</option>
              </select>
            </div>
          </div>

          <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500" aria-label="마감 색 안내">
            <span className="font-semibold text-slate-600">마감</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-urgent-solid" />3일 이내</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-soon-solid" />7일 이내</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-blue-700" />30일 이내</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full border border-blue-300 bg-white" />그 이후</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rolling-solid" />상시</span>
          </p>

          <p role="status" className="mb-3 text-sm font-semibold text-slate-600">장학 공고 {shown.length}건</p>
          {shown.length === 0 ? (
            <EmptyState
              title="해당하는 장학금이 없어요"
              description={items.length === 0 ? "아직 등록된 장학 공고가 없어요." : "선택한 조건에 맞는 공고가 없어요."}
              actionLabel={items.length > 0 ? "필터 초기화" : undefined}
              onAction={items.length > 0 ? resetFilters : undefined}
            />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {shown.map(({ item, deadline }) => (
                <ScholarshipCard
                  key={item.scholarship_id}
                  id={item.scholarship_id}
                  name={item.name}
                  sourceLabel={SOURCE_LABELS[item.source]}
                  category={item.category}
                  amount={item.amount}
                  quota={item.quota}
                  rolling={item.rolling && !item.closed}
                  status={item.status}
                  dday={deadline?.label ?? item.dday}
                  deadline={formatDeadline(deadline?.deadline ?? item.deadline_school ?? item.deadline_foundation)}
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
