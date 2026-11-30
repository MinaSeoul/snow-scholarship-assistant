import { ChevronRight, RotateCcw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { adminApi, ApiError, type ScholarshipDetail } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { PageHeader } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { formatStamp } from "@/lib/admin/format";
import { REVIEW_STATE_HINTS, REVIEW_STATE_LABELS, recordFor, resetAdminRecords, useAdminRecords, type ReviewState } from "@/lib/admin/store";
import { SOURCE_LABELS } from "@/lib/constants";
import { formatDeadline } from "@/lib/format";
import { cn } from "@/lib/utils";

type Tab = "all" | ReviewState;
// 처리할 일이 많은 순서: 미검수 → 변경됨 → 확인 필요 → 승인
const STATE_ORDER: ReviewState[] = ["pending", "changed", "needs_check", "approved"];

export default function AdminQueuePage() {
  const records = useAdminRecords();
  const [items, setItems] = useState<ScholarshipDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setError(null);
    setItems(null);
    try {
      setItems(await adminApi.listScholarships());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "공고 목록을 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(
    () => (items ?? []).map((s) => ({ s, record: recordFor(records, s.id, s.review) })),
    [items, records],
  );
  const counts = useMemo(() => {
    const result: Record<ReviewState, number> = { pending: 0, approved: 0, changed: 0, needs_check: 0 };
    for (const { record } of rows) result[record.state] += 1;
    return result;
  }, [rows]);

  const q = query.trim().toLowerCase();
  const shown = rows
    .filter(({ record }) => tab === "all" || record.state === tab)
    .filter(({ s }) => !q || `${s.id} ${s.name} ${s.organization}`.toLowerCase().includes(q))
    .sort((a, b) => STATE_ORDER.indexOf(a.record.state) - STATE_ORDER.indexOf(b.record.state) || a.s.id.localeCompare(b.s.id));

  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: "all", label: "전체", n: rows.length },
    ...STATE_ORDER.map((state) => ({ key: state, label: REVIEW_STATE_LABELS[state], n: counts[state] })),
  ];

  return (
    <AdminLayout>
      <PageHeader
        eyebrow="ADMIN · REVIEW QUEUE"
        title="공고 검수 대기열"
        description="승인한 공고만 학생 화면과 챗봇에 보여요. 고친 내용은 다시 승인해야 학생에게 반영돼요."
        action={
          <button
            type="button"
            onClick={() => {
              if (window.confirm("이 브라우저에 저장된 검수 기록(수정·승인·이력)을 모두 지울까요?")) resetAdminRecords();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />시연 기록 초기화
          </button>
        }
      />

      {!items && !error && <Loading label="공고 목록을 불러오고 있어요." />}
      {error && <EmptyState title="공고 목록을 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}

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
            <label className="flex h-9 w-full items-center gap-2 rounded-full border bg-white px-3 sm:w-72">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="공고명·기관·ID 검색"
                aria-label="공고 검색"
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>
          </div>

          {tab !== "all" && <p className="mb-3 text-xs text-slate-500">{REVIEW_STATE_HINTS[tab]}</p>}

          {shown.length === 0 ? (
            <EmptyState title="해당하는 공고가 없어요" description="다른 상태나 검색어로 찾아보세요." />
          ) : (
            <ul className="surface divide-y overflow-hidden">
              {shown.map(({ s, record }) => {
                const deadline = formatDeadline(s.deadlines?.school ?? s.deadlines?.foundation);
                return (
                  <li key={s.id}>
                    <Link to={`/admin/scholarships/${encodeURIComponent(s.id)}`} className="flex items-center gap-4 px-4 py-3.5 hover:bg-slate-50 sm:px-5">
                      <ReviewStateBadge state={record.state} className="w-[5.5rem] justify-center" />
                      <div className="min-w-0 flex-1">
                        <p className="text-wrap-ko truncate font-bold text-slate-900">{s.name}</p>
                        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                          <span>{s.id}</span>
                          <span>{SOURCE_LABELS[s.source]} · {s.organization}</span>
                          {deadline && <span>마감 {deadline}</span>}
                        </p>
                      </div>
                      <div className="hidden shrink-0 text-right text-xs text-slate-500 sm:block">
                        <p>마지막 확인</p>
                        <p className="font-semibold text-slate-700">{formatStamp(record.last_verified_at)}</p>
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
