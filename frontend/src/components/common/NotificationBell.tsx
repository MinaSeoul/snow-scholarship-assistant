import { Bell, CalendarClock, PencilLine } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useStudent } from "@/hooks/useStudent";
import { useAdminRecords } from "@/lib/admin/store";
import { buildNotifications, useNotificationReads, useStudentList, type AppNotification } from "@/lib/notifications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

const KIND_STYLE: Record<AppNotification["kind"], { icon: typeof Bell; className: string }> = {
  deadline_d1: { icon: CalendarClock, className: "bg-urgent-soft text-urgent" },
  deadline_d7: { icon: CalendarClock, className: "bg-soon-soft text-soon" },
  changed: { icon: PencilLine, className: "bg-brand-soft text-brand" },
};

export function NotificationBell() {
  const { studentId } = useStudent();
  const navigate = useNavigate();
  const { scraps } = useScraps(studentId);
  const records = useAdminRecords();
  const list = useStudentList(studentId);
  const { readIds, markRead } = useNotificationReads(studentId);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const notifications = useMemo(() => buildNotifications(list?.items ?? [], scraps, records), [list, scraps, records]);
  const read = new Set(readIds);
  const unread = notifications.filter((n) => !read.has(n.id)).length;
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
    return <span className="grid h-9 w-9 place-items-center rounded-full border text-slate-300" aria-hidden><Bell className="h-4 w-4" /></span>;
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread > 0 ? `알림 ${unread}개 읽지 않음` : "알림"}
        aria-expanded={open}
        className={cn("relative grid h-9 w-9 place-items-center rounded-full border text-slate-500 hover:bg-slate-50", open && "border-brand text-brand")}
      >
        <Bell className="h-4 w-4" />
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
              <button type="button" onClick={() => markRead(notifications.map((n) => n.id))} className="text-xs font-semibold text-brand hover:underline">
                모두 읽음
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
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
                const style = KIND_STYLE[n.kind];
                const Icon = style.icon;
                const isRead = read.has(n.id);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        markRead([n.id]);
                        setOpen(false);
                        navigate(`/scholarships/${encodeURIComponent(n.scholarshipId)}`);
                      }}
                      className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50", !isRead && "bg-purple-50/40")}
                    >
                      <span className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full", style.className)}><Icon className="h-3.5 w-3.5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("text-wrap-ko block text-sm leading-5", isRead ? "font-semibold text-slate-600" : "font-bold text-slate-900")}>{n.title}</span>
                        <span className="text-wrap-ko mt-0.5 block text-xs leading-5 text-slate-500">{n.body}</span>
                      </span>
                      {!isRead && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand" aria-label="읽지 않음" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <Link to="/saved" onClick={() => setOpen(false)} className="block border-t px-4 py-2.5 text-center text-xs font-semibold text-slate-500 hover:bg-slate-50">
            관심 공고에서 알림 설정하기
          </Link>
        </div>
      )}
    </div>
  );
}
