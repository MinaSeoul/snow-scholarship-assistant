import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, scholarshipApi, type ScholarshipListItem, type ScholarshipListResponse } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { ListItemCard } from "@/components/common/ListItemCard";
import { RecommendedScholarships } from "@/components/common/RecommendedScholarships";
import { ViewToggle } from "@/components/common/ViewToggle";
import {
  categoriesIn,
  CategoryFilter,
  DeadlineLegend,
  ExcludeClosedToggle,
  FILTER_BUTTON,
  NEUTRAL_OFF,
  RegularSemesterNote,
  SortSelect,
  SourceSelect,
  TAB_OFF,
  type Category,
  type SortOrder,
  type SourceFilter,
} from "@/components/common/ListFilters";
import { deadlineRank, nextDeadline } from "@/lib/deadline";
import { STATUS_LABELS, STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";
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


const STATUS_TAB: Record<Filter, { on: string; dot?: string }> = {
  all: { on: "border-primary bg-primary text-white" },
  eligible: { on: "border-eligible-solid bg-eligible-soft text-eligible", dot: "bg-eligible-solid" },
  needs_check: { on: "border-check-solid bg-check-soft text-check", dot: "bg-check-solid" },
  ineligible: { on: "border-ineligible-solid bg-ineligible-soft text-ineligible", dot: "bg-ineligible-solid" },
};


export default function ScholarshipListPage() {
  const navigate = useNavigate();
  const { studentId, student } = useStudent();
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState<Category | null>(null);
  const [source, setSource] = useState<SourceFilter>("all");
  const [excludeClosed, setExcludeClosed] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("recommended");

  function resetFilters() {
    setFilter("all");
    setSource("all");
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

  // 장학팀이 승인한 공고만 서버가 보내 준다
  const items = data?.items ?? [];
  const categories = categoriesIn(items);
  const matching = items.filter((item) =>
    (source === "all" || item.source === source)
    && (category === null || item.category === category)
    && (!excludeClosed || !item.closed),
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

      {!loading && !error && data && studentId && <RecommendedScholarships studentId={studentId} />}

      {loading && <Loading label="맞춤 장학금을 찾고 있어요." />}

      {!loading && error && (
        <EmptyState title="리스트를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      )}

      {!loading && !error && data && (
        <>
          <div className="-mx-4 mb-4 flex items-center gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            <div className="flex shrink-0 gap-1.5" role="group" aria-label="판정 상태 필터">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={filter === tab.key}
                  onClick={() => setFilter(tab.key)}
                  className={cn(
                    FILTER_BUTTON,
                    "inline-flex items-center gap-1.5",
                    filter === tab.key ? STATUS_TAB[tab.key].on : TAB_OFF,
                  )}
                >
                  {STATUS_TAB[tab.key].dot && <span aria-hidden className={cn("h-2 w-2 rounded-full", STATUS_TAB[tab.key].dot)} />}
                  {tab.label} <span className="opacity-80">{tab.n}</span>
                </button>
              ))}
            </div>
            <CategoryFilter options={categories} value={category} onChange={setCategory} className="ml-auto" />
            <SourceSelect value={source} onChange={setSource} />
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <DeadlineLegend />
            <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="마감 필터 및 정렬">
              <ExcludeClosedToggle checked={excludeClosed} onChange={setExcludeClosed} />
              <SortSelect value={sortOrder} onChange={setSortOrder} />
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

          <p role="status" className="mb-3 text-sm font-semibold text-slate-600">장학 공고 {shown.length}건</p>
          {shown.some(({ item }) => item.source === "internal") && <RegularSemesterNote />}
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
                <ListItemCard key={item.scholarship_id} item={item} deadline={deadline} progress={selfChecks.get(item.scholarship_id)} />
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
