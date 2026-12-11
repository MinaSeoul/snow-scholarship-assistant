import { BadgeCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DdayBadge } from "./DdayBadge";
import { StatusBadge } from "./StatusBadge";
import { SelfConfirmedBadge } from "./SelfConfirmedBadge";
import { ScrapButton } from "./ScrapButton";
import { ChangedBadge } from "./ReviewFreshness";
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
  /** 없으면 판정 배지를 빼고 보여 준다 (관리자의 학생 화면) */
  status?: ScholarshipStatus;
  dday?: string | null;
  deadline?: string | null;
  isClosed?: boolean;
  conditions: string[];
  checkCount?: number | null;
  autoCleared?: boolean;
  /** 확인할 정보를 학생이 모두 체크함 (판정 상태는 그대로) */
  selfConfirmed?: boolean;
  showScrap?: boolean;
  detailHref?: string;
  footer?: ReactNode;
  actionLabel?: string;
  /** 장학팀이 고쳐 승인한 시각. 최근 7일 안이면 "변경됨" 배지 */
  changedAt?: string | null;
}

export function ScholarshipCard({ id, name, sourceLabel, category, amount, quota, rolling, status, dday, deadline, isClosed, conditions, checkCount, autoCleared, selfConfirmed, showScrap = true, detailHref, footer, actionLabel = "상세 보기", changedAt }: ScholarshipCardProps) {
  return (
    <article className="surface flex border-purple-200 h-full flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <DdayBadge label={dday} deadline={deadline} isClosed={isClosed} rolling={rolling} className="h-12 min-w-[4.25rem] shrink-0 text-base" />
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {status && <StatusBadge status={status} />}
            {selfConfirmed && <SelfConfirmedBadge />}
            <ChangedBadge changedAt={changedAt} />
            <span className="text-xs font-semibold text-slate-500">{sourceLabel} · {category}</span>
          </div>
          <h3 className="text-wrap-ko font-bold leading-6 text-slate-900">{name}</h3>
        </div>
        {showScrap && <ScrapButton scholarshipId={id} scholarshipName={name} />}
      </div>
      {(amount || quota) && (
        <dl className="text-wrap-ko grid gap-1 text-xs text-slate-600">
          {amount && <div className="flex gap-1.5"><dt className="shrink-0 font-bold">지원 금액</dt><dd className="line-clamp-2">{amount}</dd></div>}
          {quota && <div className="flex gap-1.5"><dt className="shrink-0 font-bold">선발 규모</dt><dd className="line-clamp-2">{quota}</dd></div>}
        </dl>
      )}
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
        {selfConfirmed ? (
          <p className="text-wrap-ko inline-flex items-center gap-1 text-xs font-semibold text-eligible">
            <BadgeCheck className="h-3.5 w-3.5 shrink-0" />
            확인할 정보를 모두 본인이 확인했어요
          </p>
        ) : checkCount != null ? (
          <p className="text-wrap-ko flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-semibold">
            {autoCleared && (
              <>
                <span className="inline-flex items-center gap-1 text-eligible">
                  <BadgeCheck className="h-3.5 w-3.5 shrink-0" />
                  내 조건 충족
                </span>
                <span className="text-slate-300">·</span>
              </>
            )}
            <span className="text-check">확인 {checkCount}개</span>
          </p>
        ) : (
          <ul className="text-wrap-ko flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">{conditions.map((condition) => <li key={condition}>• {condition}</li>)}</ul>
        )}
        <Button asChild size="sm" className="shrink-0"><Link to={detailHref ?? `/scholarships/${id}`}>{actionLabel}</Link></Button>
      </div>
      {footer}
    </article>
  );
}
