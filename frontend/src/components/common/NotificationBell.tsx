import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { NotificationItem } from "@/components/common/NotificationItem";
import { useStudent } from "@/hooks/useStudent";
import { useNotifications } from "@/lib/notifications";
import { useScraps } from "@/lib/scraps";
import { cn } from "@/lib/utils";

/** 헤더 알림함에는 최근 것만 보여 주고, 전체 목록은 마이페이지 「알림」 탭에서 본다 */
const PREVIEW_COUNT = 5;

export function NotificationBell() {
  const { studentId } = useStudent();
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
            <ul className="divide-y">
              {notifications.slice(0, PREVIEW_COUNT).map((n) => (
                <NotificationItem key={n.id} n={n} markRead={markRead} onOpen={() => setOpen(false)} />
              ))}
            </ul>
          )}

          <div className="grid grid-cols-2 divide-x border-t text-center text-xs font-semibold">
            <Link to="/saved" onClick={() => setOpen(false)} className="px-3 py-2.5 text-slate-500 hover:bg-purple-50">
              알림 설정하기
            </Link>
            <Link to="/profile?tab=notifications" onClick={() => setOpen(false)} className="px-3 py-2.5 text-primary hover:bg-purple-50">
              알림 전체 보기{notifications.length > PREVIEW_COUNT ? ` (${notifications.length})` : ""}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
