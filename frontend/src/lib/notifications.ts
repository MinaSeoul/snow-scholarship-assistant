/**
 * 알림함(종 모양): 관심 공고에서 생기는 알림을 만든다.
 *
 * - 마감 알림: 알림을 켠 관심 공고가 마감 7일 이내(D-7 알림), 1일 이내(D-1 알림, 당일 포함)가 되면.
 *   서버 메일 발송(백엔드, 하루 1회 cron)과 같은 규칙이다. 메일이 생기기 전까지는 이 알림함에만 보인다.
 * - 변경 알림: 관심 공고를 장학팀이 최근에 고쳐 승인했을 때 (알림 설정과 상관없이).
 * - 읽음 표시는 이 브라우저에 학생별로 저장한다.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { scholarshipApi, type ScholarshipListItem, type ScholarshipListResponse } from "@/api/client";
import { formatStamp } from "@/lib/admin/format";
import { isRecentlyChanged, isVisibleToStudents, recordFor, type AdminRecord } from "@/lib/admin/store";
import { nextDeadline } from "@/lib/deadline";
import { formatDeadline } from "@/lib/format";
import type { Scrap } from "@/lib/scraps";

export type NotificationKind = "deadline_d1" | "deadline_d7" | "changed";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  scholarshipId: string;
  title: string;
  body: string;
  /** 정렬용: 마감 알림은 남은 날, 변경 알림은 뒤로 */
  rank: number;
}

export function buildNotifications(
  items: ScholarshipListItem[],
  scraps: Scrap[],
  records: Record<string, AdminRecord>,
): AppNotification[] {
  const byId = new Map(items.map((item) => [item.scholarship_id, item]));
  const result: AppNotification[] = [];

  for (const scrap of scraps) {
    const item = byId.get(scrap.scholarship_id);
    if (!item) continue;
    const record = recordFor(records, item.scholarship_id);
    if (!isVisibleToStudents(record)) continue;

    const next = nextDeadline(item);
    if (scrap.alert_enabled && next && !item.rolling && next.days_left <= 7) {
      const d1 = next.days_left <= 1;
      const when = formatDeadline(next.deadline);
      result.push({
        // 같은 마감·같은 단계 알림은 한 번만 (마감일이 바뀌면 새 알림)
        id: `${item.scholarship_id}:${next.deadline}:${d1 ? "d1" : "d7"}`,
        kind: d1 ? "deadline_d1" : "deadline_d7",
        scholarshipId: item.scholarship_id,
        title: d1 ? `${next.days_left <= 0 ? "오늘 마감" : "내일 마감"} · ${item.name}` : `마감 일주일 전 · ${item.name}`,
        body: d1
          ? `${when} 마감이에요. 제출 서류와 공고 원문을 다시 확인해 주세요.`
          : `${next.label} · ${when} 마감이에요. 미리 서류를 준비해 두세요.`,
        rank: next.days_left,
      });
    }

    if (isRecentlyChanged(record)) {
      result.push({
        id: `${item.scholarship_id}:changed:${record.changed_at}`,
        kind: "changed",
        scholarshipId: item.scholarship_id,
        title: `공고 내용이 바뀌었어요 · ${item.name}`,
        body: `장학팀이 ${formatStamp(record.changed_at)}에 고쳤어요. 바뀐 일정과 조건을 확인해 주세요.`,
        rank: 100,
      });
    }
  }
  return result.sort((a, b) => a.rank - b.rank);
}

const READ_PREFIX = "ssa.notifications.read.v1";
const READ_EVENT = "ssa:notifications-read-changed";
const EMPTY_READ: string[] = [];
const readCache = new Map<string, { raw: string | null; value: string[] }>();

function readIds(studentId: string): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(`${READ_PREFIX}:${studentId}`);
  } catch {
    raw = null;
  }
  const hit = readCache.get(studentId);
  if (hit && hit.raw === raw) return hit.value;
  let value = EMPTY_READ;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) value = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    value = EMPTY_READ;
  }
  readCache.set(studentId, { raw, value });
  return value;
}

function markRead(studentId: string, ids: string[]) {
  const next = Array.from(new Set([...readIds(studentId), ...ids])).slice(-300);
  try {
    window.localStorage.setItem(`${READ_PREFIX}:${studentId}`, JSON.stringify(next));
  } catch {
  }
  window.dispatchEvent(new CustomEvent(READ_EVENT));
}

function subscribeRead(onChange: () => void) {
  window.addEventListener(READ_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(READ_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useNotificationReads(studentId: string | null) {
  const ids = useSyncExternalStore(subscribeRead, () => (studentId ? readIds(studentId) : EMPTY_READ));
  const read = useCallback((list: string[]) => studentId && markRead(studentId, list), [studentId]);
  return { readIds: ids, markRead: read };
}

const listCache = new Map<string, Promise<ScholarshipListResponse>>();

export function useStudentList(studentId: string | null) {
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  useEffect(() => {
    if (!studentId) {
      setData(null);
      return;
    }
    let alive = true;
    let promise = listCache.get(studentId);
    if (!promise) {
      promise = scholarshipApi.list(studentId);
      listCache.set(studentId, promise);
      promise.catch(() => listCache.delete(studentId));
    }
    promise.then((res) => alive && setData(res)).catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [studentId]);
  return data;
}
