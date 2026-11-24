import { Link } from "react-router-dom";
import { DdayBadge } from "./DdayBadge";
import { StatusBadge } from "./StatusBadge";
import { CheckItemsBadge } from "./CheckItemsBadge";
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
}

export function ScholarshipCard({ id, name, sourceLabel, category, amount, quota, rolling, status, dday, deadline, isClosed, conditions, checkCount }: ScholarshipCardProps) {
  return (
    <article className="surface flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
      <DdayBadge label={rolling ? "상시" : dday} deadline={rolling ? null : deadline} isClosed={rolling ? false : isClosed} className="h-12 min-w-16 self-start" />
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={status} />
          {checkCount != null && <CheckItemsBadge count={checkCount} />}
          <span className="text-xs font-semibold text-slate-500">{sourceLabel}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{category}</span>
        </div>
        <h3 className="text-wrap-ko font-bold leading-6 text-slate-900">{name}</h3>
        {(amount || quota) && (
          <dl className="text-wrap-ko mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
            {amount && <div className="flex gap-1"><dt className="font-bold">지원 금액</dt><dd>{amount}</dd></div>}
            {quota && <div className="flex gap-1"><dt className="font-bold">선발 규모</dt><dd>{quota}</dd></div>}
          </dl>
        )}
        <ul className="text-wrap-ko mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">{conditions.map((condition) => <li key={condition}>• {condition}</li>)}</ul>
      </div>
      <Button asChild size="sm" className="shrink-0 self-end sm:self-center"><Link to={`/scholarships/${id}`}>상세 보기</Link></Button>
    </article>
  );
}
