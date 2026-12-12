import { ArrowRight, Award, Bell, CalendarClock, CalendarMinus, CalendarPlus, ListChecks, PencilLine } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { NotificationKind, ServerNotification } from "@/api/client";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatStamp } from "@/lib/admin/format";
import { STATUS_LABELS, type ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** 알림 한 건. 헤더 알림함(최근 몇 건)과 마이페이지 「알림」 탭(전체)이 같이 쓴다 */
type KindStyle = { icon: typeof Bell; className: string };

const KIND_STYLE: Record<NotificationKind, KindStyle> = {
  deadline_d1: { icon: CalendarClock, className: "bg-urgent-soft text-urgent" },
  deadline_d7: { icon: CalendarClock, className: "bg-soon-soft text-soon" },
  deadline_set: { icon: CalendarPlus, className: "bg-brand-soft text-brand" },
  deadline_shortened: { icon: CalendarMinus, className: "bg-urgent-soft text-urgent" },
  condition_changed: { icon: ListChecks, className: "bg-check-soft text-check" },
  deadline_extended: { icon: CalendarPlus, className: "bg-brand-soft text-brand" },
  info_changed: { icon: PencilLine, className: "bg-brand-soft text-brand" },
  award_check: { icon: Award, className: "bg-eligible-soft text-eligible" },
};
const DEFAULT_STYLE: KindStyle = { icon: Bell, className: "bg-slate-100 text-slate-500" };

function isStatus(value: unknown): value is ScholarshipStatus {
  return value === "eligible" || value === "needs_check" || value === "ineligible";
}

function bodyText(n: ServerNotification, hideStatus: boolean): string {
  if (n.kind === "deadline_d1" || n.kind === "deadline_d7") return n.body.replace(/(이에요\.)[\s\S]*$/, "$1");
  return hideStatus ? n.body.split("\n").filter((line) => !line.startsWith("내 판정:")).join("\n") : n.body;
}

function statusChange(n: ServerNotification): { before: ScholarshipStatus; after: ScholarshipStatus } | null {
  const { status_changed, status_before, status_after } = n.data ?? {};
  if (status_changed !== true || !isStatus(status_before) || !isStatus(status_after)) return null;
  return { before: status_before, after: status_after };
}

interface NotificationItemProps {
  n: ServerNotification;
  markRead: (ids: number[]) => unknown;
  /** 누른 뒤 (헤더 알림함 닫기 등) */
  onOpen?: () => void;
}

export function NotificationItem({ n, markRead, onOpen }: NotificationItemProps) {
  const navigate = useNavigate();
  const style = KIND_STYLE[n.kind as NotificationKind] ?? DEFAULT_STYLE;
  const Icon = style.icon;
  const isRead = Boolean(n.read_at);
  const change = statusChange(n);
  const cut = n.title.indexOf(" · ");
  const headline = cut >= 0 ? n.title.slice(0, cut) : n.title;
  const scholarshipName = cut >= 0 ? n.title.slice(cut + 3) : null;
  const body = bodyText(n, change !== null);
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          if (!isRead) void markRead([n.id]);
          onOpen?.();
          // 수혜 여부 확인은 나의 장학금에서 답한다
          navigate(n.kind === "award_check" ? "/my" : `/scholarships/${encodeURIComponent(n.scholarship_id)}`);
        }}
        className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-purple-50", !isRead && "bg-purple-50/40")}
      >
        <span className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full", style.className)}><Icon className="h-3.5 w-3.5" /></span>
        <span className="min-w-0 flex-1">
          {change && (
            <span className="mb-1.5 flex flex-wrap items-center gap-1" aria-label={`내 판정 ${STATUS_LABELS[change.before]}에서 ${STATUS_LABELS[change.after]}로 바뀜`}>
              <StatusBadge status={change.before} className="px-2 py-0.5 text-[11px] opacity-70" />
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              <StatusBadge status={change.after} className="px-2 py-0.5 text-[11px]" />
            </span>
          )}
          <span className={cn("text-wrap-ko block text-sm leading-5", isRead ? "font-semibold text-slate-600" : "font-bold text-slate-900")}>{headline}</span>
          {scholarshipName && (
            <span className={cn("text-wrap-ko mt-0.5 block text-[13px] leading-5", isRead ? "text-slate-500" : "font-semibold text-slate-700")}>{scholarshipName}</span>
          )}
          <span className="text-wrap-ko mt-0.5 block whitespace-pre-line text-xs leading-5 text-slate-500">{body}</span>
          <span className="mt-1 block text-[11px] text-slate-400">{formatStamp(n.created_at)}</span>
        </span>
        {!isRead && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand" aria-label="읽지 않음" />}
      </button>
    </li>
  );
}
