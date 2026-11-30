import { PencilLine, ShieldCheck } from "lucide-react";
import type { ScholarshipDetail } from "@/api/client";
import { formatStamp } from "@/lib/admin/format";
import { isRecentlyChanged, recordFor, useAdminRecords } from "@/lib/admin/store";
import { cn } from "@/lib/utils";

export function ChangedBadge({ scholarshipId, className }: { scholarshipId: string; className?: string }) {
  const records = useAdminRecords();
  const record = recordFor(records, scholarshipId);
  if (!isRecentlyChanged(record)) return null;
  return (
    <span
      title={`장학팀이 ${formatStamp(record.changed_at)}에 공고 내용을 고쳤어요. 원문도 함께 확인해 주세요.`}
      className={cn("inline-flex items-center gap-1 rounded-full border border-brand-line bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand", className)}
    >
      <PencilLine className="h-3.5 w-3.5 shrink-0" />
      변경됨
    </span>
  );
}

export function LastVerifiedNote({ scholarship }: { scholarship: ScholarshipDetail }) {
  const records = useAdminRecords();
  const record = recordFor(records, scholarship.id, scholarship.review);
  return (
    <p className="text-wrap-ko flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500">
      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-eligible" />
      <span>장학팀 마지막 확인 <b className="font-semibold text-slate-700">{formatStamp(record.last_verified_at)}</b></span>
      {isRecentlyChanged(record) && <span>· 최근 변경 {formatStamp(record.changed_at)}</span>}
      <span>· 공고가 바뀔 수 있으니 지원 전 원문을 꼭 확인해 주세요.</span>
    </p>
  );
}
