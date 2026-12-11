import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DdayBadge } from "./DdayBadge";
import { StatusBadge } from "./StatusBadge";
import { ScrapButton } from "./ScrapButton";
import { ChangedBadge } from "./ReviewFreshness";
import { cn } from "@/lib/utils";
import { cardText } from "@/lib/format";
import type { ScholarshipStatus } from "@/lib/constants";

const BADGE = "h-7 w-[5.25rem] shrink-0 justify-center px-0 py-0 text-xs";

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
  showScrap?: boolean;
  detailHref?: string;
  footer?: ReactNode;
  actionLabel?: string;
  /** 장학팀이 고쳐 승인한 시각. 최근 7일 안이면 "변경됨" 배지 */
  changedAt?: string | null;
}

export function ScholarshipCard({ id, name, sourceLabel, category, amount, quota, rolling, status, dday, deadline, isClosed, showScrap = true, detailHref, footer, actionLabel = "상세 보기", changedAt }: ScholarshipCardProps) {
  const facts = [
    { label: "지원 금액", text: cardText(amount), className: "font-semibold text-ink-sub" },
    { label: "선발 규모", text: cardText(quota), className: "" },
  ].filter(({ text }) => text);

  return (
    <article className="surface flex border-purple-200 h-full flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <DdayBadge label={dday} deadline={deadline} isClosed={isClosed} rolling={rolling} className={BADGE} />
          {status && <StatusBadge status={status} className={BADGE} />}
          <ChangedBadge changedAt={changedAt} className={BADGE} />
        </div>
        {showScrap && <ScrapButton scholarshipId={id} scholarshipName={name} className="-my-1 -mr-2" />}
      </div>
      <div>
        <h3 title={name} className="line-clamp-2 break-keep sm:line-clamp-1 sm:break-all text-lg font-bold leading-7 text-slate-900">{name}</h3>
        <p className="mt-0.5 text-xs font-semibold text-slate-500">{sourceLabel} · {category}</p>
      </div>
      <div className="relative mt-auto">
        <div className="min-h-[3.125rem] min-w-0">
          {facts.length > 0 && (
            <dl className="grid gap-0.5 text-slate-600">
              {facts.map(({ label, text, className }, index) => (
                <div key={label} title={text ?? undefined} className={cn("flex min-w-0 gap-2.5 text-sm leading-6", index > 0 && "pr-24")}>
                  <dt className="flex h-6 shrink-0 items-center gap-2.5 font-medium text-slate-500">{label}<span aria-hidden className="h-3 w-px bg-purple-300" /></dt>
                  <dd className={cn("min-w-0 truncate", className)}>{text}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <Link
          to={detailHref ?? `/scholarships/${id}`}
          aria-label={`${name} ${actionLabel}`}
          className="absolute -bottom-1.5 -right-2 inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
        >
          {actionLabel}
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      {footer}
    </article>
  );
}
