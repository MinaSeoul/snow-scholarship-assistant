import { Link } from "react-router-dom";
import { DdayBadge } from "./DdayBadge";
import { StatusBadge } from "./StatusBadge";
import { CheckItemsBadge } from "./CheckItemsBadge";
import { AutoClearedBadge } from "./AutoClearedBadge";
import { Button } from "@/components/ui/button";
import type { ScholarshipStatus } from "@/lib/constants";

interface ScholarshipCardProps {
  id: string;
  name: string;
  sourceLabel: string;
  category: string;
  amount?: string | null;
  quota?: string | null;
  rolling?: boolean;
  status: ScholarshipStatus;
  dday?: string | null;
  deadline?: string | null;
  isClosed?: boolean;
  conditions: string[];
  checkCount?: number | null;
  autoCleared?: boolean;
}

export function ScholarshipCard({ id, name, sourceLabel, category, amount, quota, rolling, status, dday, deadline, isClosed, conditions, checkCount, autoCleared }: ScholarshipCardProps) {
  return (
    <article className="surface flex h-full flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <DdayBadge label={dday} deadline={deadline} isClosed={isClosed} rolling={rolling} className="h-12 min-w-[4.25rem] shrink-0 text-base" />
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={status} />
            {autoCleared && <AutoClearedBadge />}
            {checkCount != null && <CheckItemsBadge count={checkCount} />}
            <span className="text-xs font-semibold text-slate-500">{sourceLabel}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{category}</span>
          </div>
          <h3 className="text-wrap-ko font-bold leading-6 text-slate-900">{name}</h3>
        </div>
      </div>
      {(amount || quota) && (
        <dl className="text-wrap-ko grid gap-1 text-xs text-slate-600">
          {amount && <div className="flex gap-1.5"><dt className="shrink-0 font-bold">지원 금액</dt><dd className="line-clamp-2">{amount}</dd></div>}
          {quota && <div className="flex gap-1.5"><dt className="shrink-0 font-bold">선발 규모</dt><dd className="line-clamp-2">{quota}</dd></div>}
        </dl>
      )}
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <ul className="text-wrap-ko flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">{conditions.map((condition) => <li key={condition}>• {condition}</li>)}</ul>
        <Button asChild size="sm" className="shrink-0"><Link to={`/scholarships/${id}`}>상세 보기</Link></Button>
      </div>
    </article>
  );
}
