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
  const href = detailHref ?? `/scholarships/${id}`;
  return (
    <article className="surface relative flex h-full flex-col gap-3 border-purple-200 p-4 transition-colors hover:border-purple-400 sm:p-5">
      {/* 카드 어디를 눌러도 상세로 간다. 안쪽 버튼(책갈피·하단 버튼)은 relative z-10으로 이 링크 위에 둔다.
          키보드·화면 낭독기는 아래 "상세 보기" 버튼을 쓰므로 이 링크는 건너뛴다 */}
      <Link to={href} aria-hidden tabIndex={-1} className="absolute inset-0 rounded-[inherit]" />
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
        {showScrap && <ScrapButton scholarshipId={id} scholarshipName={name} className="relative z-10" />}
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
        <Button asChild size="sm" className="relative z-10 shrink-0"><Link to={href}>{actionLabel}</Link></Button>
      </div>
      {footer && <div className="relative z-10">{footer}</div>}
    </article>
  );
}
