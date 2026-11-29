import { Check, ChevronDown, Copy } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, scholarshipApi, type ScholarshipListItem, type ScholarshipListResponse } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { ScholarshipCard } from "@/components/common/ScholarshipCard";
import { formatDeadline } from "@/lib/format";
import { SOURCE_LABELS, STATUS_LABELS, STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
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

function remainingChecks(item: ScholarshipListItem, progress?: CheckProgress): number {
  return progress ? progress.total - progress.done : item.summary.to_check;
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
  } else {
    // 서버 순서(상태 → 마감 여부 → …)는 그대로 두고, 같은 칸 안에서 본인 확인을 마친 공고만 위로 올린다
    const rank = (item: ScholarshipListItem) => STATUS_ORDER.indexOf(item.status as ScholarshipStatus);
    shown.sort((a, b) =>
      rank(a.item) - rank(b.item)
      || Number(a.item.closed) - Number(b.item.closed)
      || Number(isSelfConfirmed(b.item)) - Number(isSelfConfirmed(a.item)),
    );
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
                <span className="relative grid h-4 w-4 shrink-0 place-items-center">
                  <input
                    type="checkbox"
                    checked={excludeClosed}
                    onChange={(event) => setExcludeClosed(event.target.checked)}
                    className="peer h-4 w-4 cursor-pointer appearance-none rounded border-[1.5px] border-soon bg-white checked:bg-soon focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soon"
                  />
                  <Check aria-hidden strokeWidth={3} className="pointer-events-none absolute h-3 w-3 text-white opacity-0 peer-checked:opacity-100" />
                </span>
                마감 공고 제외
              </label>
              <div className="relative">
                <select
                  aria-label="장학 공고 정렬"
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value === "deadline" ? "deadline" : "recommended")}
                  className={cn(
                    FILTER_BUTTON,
                    "cursor-pointer appearance-none pr-9 text-soon",
                    sortOrder === "deadline" ? "border-soon bg-soon-soft" : "border-soon-line bg-white",
                  )}
                >
                  <option value="recommended">추천순</option>
                  <option value="deadline">마감 임박순</option>
                </select>
                <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-soon" />
              </div>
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

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm font-semibold text-slate-600">장학 공고 {shown.length}건</p>
            <button
              type="button"
              onClick={() => void exportMarkdown()}
              disabled={exportState === "working"}
              title="마감 전 후보 장학금과 준비 서류를 Markdown으로 복사해요. 노션 등에 붙여 넣을 수 있어요."
              className={cn(
                FILTER_BUTTON,
                "inline-flex items-center gap-1.5 disabled:cursor-wait disabled:opacity-60",
                exportState === "error"
                  ? "border-ineligible-line bg-white text-ineligible"
                  : exportState === "copied" || exportState === "downloaded"
                    ? "border-brand bg-brand-soft text-brand"
                    : "border-brand-line bg-white text-brand hover:bg-brand-soft",
              )}
            >
              {exportState === "copied" || exportState === "downloaded" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {EXPORT_LABELS[exportState]}
            </button>
            <span role="status" className="sr-only">
              {exportState === "idle" || exportState === "working" ? "" : EXPORT_MESSAGES[exportState]}
            </span>
          </div>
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
                  checkCount={item.status === "needs_check" ? remainingChecks(item, selfChecks.get(item.scholarship_id)) : null}
                  autoCleared={item.status === "needs_check" && item.summary.auto_cleared}
                  selfConfirmed={isSelfConfirmed(item)}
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
