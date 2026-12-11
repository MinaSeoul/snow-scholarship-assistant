import { BadgeCheck, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DdayBadge } from "./DdayBadge";
import { StatusBadge } from "./StatusBadge";
import { SelfConfirmedBadge } from "./SelfConfirmedBadge";
import { ScrapButton } from "./ScrapButton";
import { ChangedBadge } from "./ReviewFreshness";
import { cn } from "@/lib/utils";
import { cardText } from "@/lib/format";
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
  const facts = [
    { label: "지원 금액", text: cardText(amount), className: "font-semibold text-ink-sub" },
    { label: "선발 규모", text: cardText(quota), className: "" },
  ].filter(({ text }) => text);

  return (
    <article className="surface flex border-purple-200 h-full flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <DdayBadge label={dday} deadline={deadline} isClosed={isClosed} rolling={rolling} className="h-7 w-[4.5rem] shrink-0 px-0 py-0" />
          {status && <StatusBadge status={status} className="h-7 py-0" />}
          {selfConfirmed && <SelfConfirmedBadge />}
          <ChangedBadge changedAt={changedAt} />
        </div>
        {showScrap && <ScrapButton scholarshipId={id} scholarshipName={name} className="-my-1 -mr-2" />}
      </div>
      <div>
        <h3 className="text-wrap-ko text-lg font-bold leading-7 text-slate-900">{name}</h3>
        <p className="mt-0.5 text-xs font-semibold text-slate-500">{sourceLabel} · {category}</p>
      </div>
      {facts.length > 0 && (
        <dl className="text-wrap-ko grid gap-0.5 text-slate-600">
          {facts.map(({ label, text, className }) => (
            <div key={label} className="flex gap-2.5 text-sm leading-6">
              <dt className="flex h-6 shrink-0 items-center gap-2.5 font-medium text-slate-500">{label}<span aria-hidden className="h-3 w-px bg-purple-300" /></dt>
              <dd className={cn("line-clamp-2", className)}>{text}</dd>
            </div>
          ))}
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
        <Link
          to={detailHref ?? `/scholarships/${id}`}
          aria-label={`${name} ${actionLabel}`}
          className="-my-1 -mr-2 inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
        >
          {actionLabel}
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      {footer}
    </article>
  );
}
