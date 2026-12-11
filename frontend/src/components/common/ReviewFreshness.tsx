import { PencilLine, ShieldCheck } from "lucide-react";
import type { ScholarshipDetail } from "@/api/client";
import { formatStamp } from "@/lib/admin/format";
import { cn } from "@/lib/utils";
import { nowMs } from "@/lib/today";

const CHANGED_BADGE_DAYS = 7;

/** 장학팀이 최근 7일 안에 고쳐 승인했는가 */
export function isRecentlyChanged(changedAt: string | null | undefined, now = nowMs()): boolean {
  if (!changedAt) return false;
  return now - Date.parse(changedAt) < CHANGED_BADGE_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * "변경됨" 배지. changed_at은 지금 관리자 API에만 있고 학생 API에는 없다
 * (학생 API에 last_verified_at·changed_at을 넣을지는 팀 결정 대기). 값이 없으면 보이지 않는다.
 */
export function ChangedBadge({ changedAt, className }: { changedAt?: string | null; className?: string }) {
  if (!isRecentlyChanged(changedAt)) return null;
  return (
    <span
      title={`장학팀이 ${formatStamp(changedAt)}에 공고 내용을 고쳤어요. 원문도 함께 확인해 주세요.`}
      className={cn("inline-flex items-center gap-1 rounded-lg border border-brand-line bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand", className)}
    >
      <PencilLine className="h-3.5 w-3.5 shrink-0" />
      변경됨
    </span>
  );
}

/** 마지막 확인 시각. 서버가 따로 주지 않으면 공고의 검수 시각(review.reviewed_at)을 쓴다 */
export function LastVerifiedNote({
  scholarship,
  lastVerifiedAt,
  changedAt,
}: {
  scholarship: ScholarshipDetail;
  lastVerifiedAt?: string | null;
  changedAt?: string | null;
}) {
  const verified = lastVerifiedAt ?? scholarship.review?.reviewed_at ?? null;
  return (
    <p className="text-wrap-ko flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500">
      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-eligible" />
      {verified && <span>장학팀 마지막 확인 <b className="font-semibold text-slate-700">{formatStamp(verified)}</b> ·</span>}
      {isRecentlyChanged(changedAt) && <span>최근 변경 {formatStamp(changedAt)} ·</span>}
      <span>공고가 바뀔 수 있으니 지원 전 원문을 꼭 확인해 주세요.</span>
    </p>
  );
}
