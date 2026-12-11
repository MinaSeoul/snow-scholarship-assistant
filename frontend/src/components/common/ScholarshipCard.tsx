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
/** compact: 캘린더 오른쪽처럼 좁은 칸에 놓을 때 배지·제목을 한 단계 작게 */
const BADGE_COMPACT = "h-6 w-[4.5rem] shrink-0 justify-center gap-0.5 px-0 py-0 text-[11px] [&_svg]:h-3 [&_svg]:w-3";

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
  compact?: boolean;
}

export function ScholarshipCard({ id, name, sourceLabel, category, amount, quota, rolling, status, dday, deadline, isClosed, showScrap = true, detailHref, footer, actionLabel = "상세 보기", changedAt, compact = false }: ScholarshipCardProps) {
  const badge = compact ? BADGE_COMPACT : BADGE;
  const facts = [
    { label: "지원 금액", text: cardText(amount), className: "font-semibold text-ink-sub" },
    { label: "선발 규모", text: cardText(quota), className: "" },
  ].filter(({ text }) => text);

  return (
    <article className={cn("surface flex border-purple-200 h-full flex-col gap-3 p-4 sm:p-5", compact && "relative transition-colors hover:border-brand-line hover:bg-purple-50/40")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <DdayBadge label={dday} deadline={deadline} isClosed={isClosed} rolling={rolling} className={badge} />
          {status && <StatusBadge status={status} className={badge} />}
          <ChangedBadge changedAt={changedAt} className={badge} />
        </div>
        {showScrap && <ScrapButton scholarshipId={id} scholarshipName={name} className={cn("-my-1 -mr-2", compact && "relative z-10")} />}
      </div>
      <div>
        <h3 title={name} className={cn("line-clamp-2 break-keep sm:line-clamp-1 sm:break-all font-bold text-slate-900", compact ? "text-base leading-6" : "text-lg leading-7")}>
          {/* compact는 「상세 보기」 버튼 대신 카드 전체가 상세 링크 (링크 영역을 카드 크기로 늘림, 책갈피는 그 위에) */}
          {compact ? (
            <Link
              to={detailHref ?? `/scholarships/${id}`}
              className="after:absolute after:inset-0 after:z-[1] after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-purple-300"
            >
              {name}
            </Link>
          ) : name}
        </h3>
        <p className="mt-0.5 text-xs font-semibold text-slate-500">{sourceLabel} · {category}</p>
      </div>
      <div className="relative mt-auto">
        <div className={cn("min-w-0", !compact && "min-h-[3.125rem]")}>
          {facts.length > 0 && (
            <dl className="grid gap-0.5 text-slate-600">
              {facts.map(({ label, text, className }, index) => (
                <div key={label} title={text ?? undefined} className={cn("flex min-w-0 gap-2.5 text-sm leading-6", index > 0 && !compact && "pr-24")}>
                  <dt className="flex h-6 shrink-0 items-center gap-2.5 font-medium text-slate-500">{label}<span aria-hidden className="h-3 w-px bg-purple-300" /></dt>
                  <dd className={cn("min-w-0 truncate", className)}>{text}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {!compact && <Link
          to={detailHref ?? `/scholarships/${id}`}
          aria-label={`${name} ${actionLabel}`}
          className="absolute -bottom-1.5 -right-2 inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
        >
          {actionLabel}
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>}
      </div>
      {footer}
    </article>
  );
}
