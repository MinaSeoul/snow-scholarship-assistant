/**
 * 알림함(종 모양): 서버 `/notifications`의 알림을 보여 준다. 다른 브라우저에서도 알림과 읽음이 유지된다.
 *
 * - 마감 알림(deadline_d7·deadline_d1): 마감 알림을 켠 관심 공고의 마감 7일·1일 전. 서버가 알림함을 열 때 만든다.
 * - 변경 알림(deadline_shortened·condition_changed·deadline_extended·info_changed): 관리자가 관심 공고를 고쳐 승인했을 때.
 * - 제목·본문은 서버 문구를 그대로 쓴다 (판정 단정 금지 규칙을 서버가 지킨다).
 * - 알림함을 열 때와 창으로 돌아올 때 다시 불러온다.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  ApiError,
  notificationApi,
  scholarshipApi,
  type ScholarshipListResponse,
  type ServerNotification,
} from "@/api/client";

export interface NotificationState {
  items: ServerNotification[];
  unreadCount: number;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
}

const IDLE: NotificationState = { items: [], unreadCount: 0, status: "idle", error: null };
const states = new Map<string, NotificationState>();
const listeners = new Set<() => void>();
const loading = new Map<string, Promise<void>>();

function getState(studentId: string): NotificationState {
  return states.get(studentId) ?? IDLE;
}

function setState(studentId: string, patch: Partial<NotificationState>) {
  states.set(studentId, { ...getState(studentId), ...patch });
  listeners.forEach((fn) => fn());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function loadNotifications(studentId: string): Promise<void> {
  const running = loading.get(studentId);
  if (running) return running;
  if (getState(studentId).status !== "ready") setState(studentId, { status: "loading", error: null });
  const promise = notificationApi
    .list(studentId)
    .then((res) => setState(studentId, { items: res.items, unreadCount: res.unread_count, status: "ready", error: null }))
    .catch((e) =>
      setState(studentId, { status: "error", error: e instanceof ApiError ? e.message : "알림을 불러오지 못했어요." }),
    )
    .finally(() => loading.delete(studentId));
  loading.set(studentId, promise);
  return promise;
}

/** 읽음 표시. 화면에 먼저 반영하고, 서버가 돌려준 안 읽은 개수로 맞춘다. 실패하면 다시 불러온다 */
async function markRead(studentId: string, ids: number[] | "all") {
  const now = new Date().toISOString();
  const state = getState(studentId);
  const target = ids === "all" ? null : new Set(ids);
  const items = state.items.map((n) => (!n.read_at && (!target || target.has(n.id)) ? { ...n, read_at: now } : n));
  const unreadCount = ids === "all" ? 0 : Math.max(0, state.unreadCount - state.items.filter((n) => !n.read_at && target?.has(n.id)).length);
  setState(studentId, { items, unreadCount });
  try {
    const res = await notificationApi.markRead(studentId, ids === "all" ? { all: true } : { ids });
    setState(studentId, { unreadCount: res.unread_count });
  } catch {
    await loadNotifications(studentId);
  }
}

export function useNotifications(studentId: string | null) {
  const state = useSyncExternalStore(subscribe, () => (studentId ? getState(studentId) : IDLE));

  useEffect(() => {
    if (!studentId) return;
    void loadNotifications(studentId);
    const onFocus = () => void loadNotifications(studentId);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [studentId]);

  const reload = useCallback(() => (studentId ? loadNotifications(studentId) : Promise.resolve()), [studentId]);
  const read = useCallback((ids: number[] | "all") => (studentId ? markRead(studentId, ids) : Promise.resolve()), [studentId]);

  return { ...state, loading: state.status === "idle" || state.status === "loading", reload, markRead: read };
}

const listCache = new Map<string, Promise<ScholarshipListResponse>>();
const listVersion = new Map<string, number>(); // 판정이 바뀌면 올려서 useStudentList가 다시 불러오게 한다
const listListeners = new Set<() => void>();

/** 학생 판정이 바뀌었을 때(직접 확인 버튼 등) 캐시를 버리고 쓰는 화면이 다시 불러오게 한다 */
export function refreshStudentList(studentId: string) {
  listCache.delete(studentId);
  listVersion.set(studentId, (listVersion.get(studentId) ?? 0) + 1);
  listListeners.forEach((fn) => fn());
}

function subscribeList(fn: () => void) {
  listListeners.add(fn);
  return () => {
    listListeners.delete(fn);
  };
}

export function useStudentList(studentId: string | null) {
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  const version = useSyncExternalStore(subscribeList, () => (studentId ? listVersion.get(studentId) ?? 0 : 0));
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
  }, [studentId, version]);
  return data;
}
