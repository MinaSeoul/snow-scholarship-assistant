import { ArrowRight, Award, Bell, CalendarClock, CalendarMinus, CalendarPlus, ListChecks, PencilLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { NotificationKind, ServerNotification } from "@/api/client";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useStudent } from "@/hooks/useStudent";
import { formatStamp } from "@/lib/admin/format";
import { STATUS_LABELS, type ScholarshipStatus } from "@/lib/constants";
import { useNotifications } from "@/lib/notifications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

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

export function NotificationBell() {
  const { studentId } = useStudent();
  const navigate = useNavigate();
  const { scraps } = useScraps(studentId);
  const { items: notifications, unreadCount: unread, loading, error, reload, markRead } = useNotifications(studentId);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const alertCount = scraps.filter((s) => s.alert_enabled).length;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!studentId) {
    return <span className="grid h-9 w-9 place-items-center rounded-full text-slate-300" aria-hidden><Bell className="h-5 w-5" /></span>;
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!open) void reload();
          setOpen((v) => !v);
        }}
        aria-label={unread > 0 ? `알림 ${unread}개 읽지 않음` : "알림"}
        aria-expanded={open}
        className={cn("relative grid h-9 w-9 place-items-center rounded-full text-primary hover:bg-purple-50", open && "bg-purple-50")}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="알림함" className="absolute right-0 top-11 z-40 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-white shadow-xl shadow-purple-900/10">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <p className="font-bold">알림</p>
            {unread > 0 && (
              <button type="button" onClick={() => void markRead("all")} className="text-xs font-semibold text-brand hover:underline">
                모두 읽음
              </button>
            )}
          </div>

          {error && notifications.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm font-semibold text-slate-700">알림을 불러오지 못했어요</p>
              <p className="text-wrap-ko mt-1 text-xs leading-5 text-slate-500">{error}</p>
              <button type="button" onClick={() => void reload()} className="mt-3 text-xs font-semibold text-brand hover:underline">
                다시 불러오기
              </button>
            </div>
          ) : loading && notifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">알림을 불러오고 있어요.</p>
          ) : notifications.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm font-semibold text-slate-700">새 알림이 없어요</p>
              <p className="text-wrap-ko mt-1 text-xs leading-5 text-slate-500">
                {alertCount > 0
                  ? `마감 알림을 켠 관심 공고 ${alertCount}건이 마감 7일 전, 1일 전이 되면 여기에 알려 드려요.`
                  : "관심 공고에서 마감 알림을 켜면 마감 7일 전, 1일 전에 알려 드려요."}
              </p>
            </div>
          ) : (
            <ul className="max-h-[22rem] divide-y overflow-y-auto">
              {notifications.map((n) => {
                const style = KIND_STYLE[n.kind as NotificationKind] ?? DEFAULT_STYLE;
                const Icon = style.icon;
                const isRead = Boolean(n.read_at);
                const change = statusChange(n);
                const cut = n.title.indexOf(" · ");
                const headline = cut >= 0 ? n.title.slice(0, cut) : n.title;
                const scholarshipName = cut >= 0 ? n.title.slice(cut + 3) : null;
                const body = bodyText(n, change !== null);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isRead) void markRead([n.id]);
                        setOpen(false);
                        // 수혜 여부 확인은 나의 장학금에서 답한다
                        navigate(n.kind === "award_check" ? "/prepare" : `/scholarships/${encodeURIComponent(n.scholarship_id)}`);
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
              })}
            </ul>
          )}

          <Link to="/saved" onClick={() => setOpen(false)} className="block border-t px-4 py-2.5 text-center text-xs font-semibold text-slate-500 hover:bg-purple-50">
            관심 공고에서 알림 설정하기
          </Link>
        </div>
      )}
    </div>
  );
}
