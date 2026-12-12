import { useState } from "react";
import { Link } from "react-router-dom";
import type { StudentProfile } from "@/api/client";
import { DetailCard, DetailSection } from "@/components/common/DetailParts";
import { NotificationItem } from "@/components/common/NotificationItem";
import { ContactProfileSection } from "@/components/common/profile/ProfileSections";
import { useNotifications } from "@/lib/notifications";
import { cn } from "@/lib/utils";

/** 마이페이지 「알림」 탭: 알림 전체 목록(헤더 알림함은 최근 몇 건만)과 알림 받는 메일.
 *  서버는 최근 50건을 준다 (/notifications 기본값). */
type Filter = "all" | "unread";

export function NotificationsTab({ student }: { student: StudentProfile }) {
  const { items, unreadCount, loading, error, reload, markRead } = useNotifications(student.student_id);
  const [filter, setFilter] = useState<Filter>("all");
  const shown = filter === "unread" ? items.filter((n) => !n.read_at) : items;
  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: `전체 ${items.length}` },
    { key: "unread", label: `안 읽음 ${unreadCount}` },
  ];

  return (
    <>
      <DetailSection
        title="알림"
        note={unreadCount > 0 ? <button type="button" onClick={() => void markRead("all")} className="font-bold text-primary hover:underline">모두 읽음</button> : undefined}
      >
        <div role="group" aria-label="알림 보기" className="mb-3 flex gap-2">
          {filters.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
              className={cn("h-8 rounded-full border px-3.5 text-[13px] font-semibold", filter === key ? "border-purple-300 bg-purple-50 text-primary" : "bg-white text-slate-500 hover:text-slate-700")}>
              {label}
            </button>
          ))}
        </div>
        <DetailCard>
          {error && items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700">알림을 불러오지 못했어요</p>
              <p className="text-wrap-ko mt-1 text-xs leading-5 text-slate-500">{error}</p>
              <button type="button" onClick={() => void reload()} className="mt-3 text-xs font-semibold text-brand hover:underline">다시 불러오기</button>
            </div>
          ) : loading && items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-500">알림을 불러오고 있어요.</p>
          ) : shown.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700">{filter === "unread" ? "읽지 않은 알림이 없어요" : "아직 받은 알림이 없어요"}</p>
              <p className="text-wrap-ko mt-1 text-xs leading-5 text-slate-500">
                관심 공고에서 마감 알림을 켜면 마감 7일 전, 1일 전에 알려 드려요. <Link to="/saved" className="font-semibold text-primary hover:underline">관심 공고로 가기</Link>
              </p>
            </div>
          ) : (
            <ul className="divide-y">
              {shown.map((n) => <NotificationItem key={n.id} n={n} markRead={markRead} />)}
            </ul>
          )}
        </DetailCard>
        {items.length >= 50 && <p className="mt-2 text-xs text-slate-500">최근 알림 50건까지 보여요.</p>}
      </DetailSection>
      <ContactProfileSection student={student} />
      <p className="mt-2 text-xs text-slate-500">
        어떤 공고의 알림을 받을지는 <Link to="/saved" className="font-semibold text-primary hover:underline">관심 공고</Link>에서 공고마다 켜고 끌 수 있어요.
      </p>
    </>
  );
}
