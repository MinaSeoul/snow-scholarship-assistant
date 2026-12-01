import { ClipboardCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { PageTitle } from "@/components/common/PageTitle";
import { formatStamp } from "@/lib/admin/format";
import { useAdminSession } from "@/lib/admin/session";
import { HISTORY_ACTION_LABELS, REVIEW_STATE_LABELS, useAdminList, type HistoryEntry, type ReviewState } from "@/lib/admin/store";

const STATE_ORDER: ReviewState[] = ["pending", "changed", "needs_check", "approved"];

export default function AdminProfilePage() {
  const { session } = useAdminSession();
  const { data } = useAdminList();
  const items = data?.items ?? null;
  const counts = data?.counts;
  const [recent, setRecent] = useState<{ id: string; name: string; h: HistoryEntry }[] | null>(null);

  // 처리 기록이 있을 만한 공고(검수 기록·수정본·미승인)만 불러와 이력을 모은다
  useEffect(() => {
    if (!items) return;
    let alive = true;
    const touched = items.filter((s) => s.changed_at || s.has_draft || s.state !== "approved" || s.last_verified_at);
    Promise.all(touched.map((s) => adminApi.get(s.scholarship_id).catch(() => null))).then((details) => {
      if (!alive) return;
      const rows = details.flatMap((d) =>
        d ? d.record.history.map((h) => ({ id: d.scholarship.id, name: d.scholarship.name, h })) : [],
      );
      setRecent(rows.sort((a, b) => b.h.at.localeCompare(a.h.at)).slice(0, 10));
    });
    return () => {
      alive = false;
    };
  }, [items]);

  return (
    <AdminLayout>
      <PageTitle
        eyebrow="ADMIN PROFILE"
        title="관리자 프로필"
        description="검수 계정 정보와 처리 현황이에요."
      />

      <div className="mb-6 flex flex-col gap-4 rounded-2xl bg-brand-deep p-5 text-white sm:flex-row sm:items-center">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/10"><ClipboardCheck /></div>
        <div className="flex-1">
          <h2 className="text-lg font-extrabold">{session?.name ?? "장학팀 관리자"}</h2>
          <p className="mt-1 text-xs text-purple-100">공고를 검수하고 승인해 학생 화면과 챗봇에 반영해요.</p>
        </div>
        <span className="text-xs font-bold text-purple-200">{session?.admin_id}</span>
      </div>

      <section aria-labelledby="admin-stats" className="mb-8">
        <h2 id="admin-stats" className="mb-3 text-lg font-extrabold">검수 현황</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="surface p-4">
            <p className="text-xs font-bold text-slate-500">전체 공고</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums">{items ? items.length : "–"}</p>
          </div>
          {STATE_ORDER.map((state) => (
            <div key={state} className="surface p-4">
              <ReviewStateBadge state={state} />
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">{counts ? counts[state] : "–"}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="admin-recent">
        <h2 id="admin-recent" className="mb-3 text-lg font-extrabold">최근 처리 기록</h2>
        {recent === null ? (
          <p className="surface p-4 text-sm text-slate-500">처리 기록을 불러오고 있어요.</p>
        ) : recent.length === 0 ? (
          <p className="surface p-4 text-sm text-slate-500">아직 처리한 기록이 없어요. 검수 대기열에서 공고를 수정하거나 승인하면 여기에 쌓여요.</p>
        ) : (
          <ul className="surface divide-y overflow-hidden">
            {recent.map(({ id, name, h }) => (
              <li key={`${id}-${h.id ?? h.at}`}>
                <Link to={`/admin/scholarships/${encodeURIComponent(id)}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-slate-50 sm:px-5">
                  <span className="w-32 shrink-0 text-xs text-slate-500">{formatStamp(h.at)}</span>
                  <span className="font-bold">{HISTORY_ACTION_LABELS[h.action]}{h.changes.length > 0 ? ` · ${h.changes.length}건` : ""}</span>
                  <span className="text-wrap-ko min-w-0 flex-1 truncate text-slate-700">{name}</span>
                  {h.note && <span className="text-wrap-ko w-full text-xs text-slate-500 sm:w-auto">{h.note}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mt-6 text-xs text-slate-400">
        {REVIEW_STATE_LABELS.approved}·{REVIEW_STATE_LABELS.changed} 공고만 학생 화면과 챗봇에 보여요. 처리 기록은 서버에 남아 다른 브라우저에서도 보여요.
      </p>
    </AdminLayout>
  );
}
