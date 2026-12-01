import { ChevronDown, ChevronRight, RotateCcw, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { PageHeader } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { formatStamp } from "@/lib/admin/format";
import { errorMessage, REVIEW_STATE_HINTS, REVIEW_STATE_LABELS, useAdminList, type ReviewState } from "@/lib/admin/store";
import { SOURCE_LABELS } from "@/lib/constants";
import { formatDeadline } from "@/lib/format";
import { cn } from "@/lib/utils";

type Tab = "all" | ReviewState;
// 처리할 일이 많은 순서: 미검수 → 변경됨 → 확인 필요 → 승인
const STATE_ORDER: ReviewState[] = ["pending", "changed", "needs_check", "approved"];

export default function AdminQueuePage() {
  const { data, error, reload } = useAdminList();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | keyof typeof SOURCE_LABELS>("all");
  const [retryNotice, setRetryNotice] = useState<string | null>(null);

  const items = data?.items ?? null;
  const q = query.trim().toLowerCase();
  const bySource = (items ?? []).filter((s) => source === "all" || s.source === source);
  const shown = bySource
    .filter((s) => tab === "all" || s.state === tab)
    .filter((s) => !q || `${s.scholarship_id} ${s.name}`.toLowerCase().includes(q))
    .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.scholarship_id.localeCompare(b.scholarship_id));

  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: "all", label: "전체", n: bySource.length },
    ...STATE_ORDER.map((state) => ({ key: state, label: REVIEW_STATE_LABELS[state], n: bySource.filter((s) => s.state === state).length })),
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

      {!items && !error && <Loading label="공고 목록을 불러오고 있어요." />}
      {error && <EmptyState title="공고 목록을 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void reload()} />}

      {items && (
        <>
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
                onChange={(e) => setSource(e.target.value as typeof source)}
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
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>
            </div>
          </div>

          {tab !== "all" && <p className="mb-3 text-xs text-slate-500">{REVIEW_STATE_HINTS[tab]}</p>}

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
        </>
      )}
    </AdminLayout>
  );
}
