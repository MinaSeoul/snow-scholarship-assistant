/**
 * 관심 공고(스크랩): 학생이 저장한 공고 목록. 서버 `/scraps`에 저장한다 (다른 브라우저에서도 유지).
 *
 * - 화면은 `useScraps` 훅만 쓴다. 학생별 목록을 한 번 불러와 메모리에 두고, 같은 탭의 여러 컴포넌트
 *   (카드 버튼, 알림 토글, 관심 공고 화면, 알림함)가 같은 값을 본다.
 * - 저장·삭제·알림 켜기는 화면에 먼저 반영하고 서버에 보낸다. 서버가 실패하면 서버 값으로 되돌리고 오류를 알린다.
 * - 예전 localStorage 기록(ssa.scraps.v1)은 옮기지 않는다.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ApiError, scrapApi } from "@/api/client";

export interface Scrap {
  scholarship_id: string;
  saved_at: string;
  /** 마감 알림(D-7·D-1) 켜짐. 기본 꺼짐, 학생이 직접 켠다 */
  alert_enabled: boolean;
}

export interface ScrapState {
  scraps: Scrap[];
  status: "idle" | "loading" | "ready" | "error";
  /** 목록을 불러오지 못했을 때 */
  error: string | null;
  /** 마지막 저장·삭제·알림 변경이 실패했을 때 */
  actionError: string | null;
}

const IDLE: ScrapState = { scraps: [], status: "idle", error: null, actionError: null };
const states = new Map<string, ScrapState>();
const listeners = new Set<() => void>();
const loading = new Map<string, Promise<void>>();

function getState(studentId: string): ScrapState {
  return states.get(studentId) ?? IDLE;
}

function setState(studentId: string, patch: Partial<ScrapState>) {
  states.set(studentId, { ...getState(studentId), ...patch });
  listeners.forEach((fn) => fn());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function message(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

export function loadScraps(studentId: string, force = false): Promise<void> {
  const running = loading.get(studentId);
  if (running) return running;
  if (!force && getState(studentId).status === "ready") return Promise.resolve();

  setState(studentId, { status: getState(studentId).status === "ready" ? "ready" : "loading", error: null });
  const promise = scrapApi
    .list(studentId)
    .then((res) => {
      setState(studentId, {
        status: "ready",
        error: null,
        scraps: res.items.map((x) => ({ scholarship_id: x.scholarship_id, saved_at: x.scraped_at, alert_enabled: x.alert_enabled })),
      });
    })
    .catch((e) => {
      setState(studentId, { status: "error", error: message(e, "관심 공고를 불러오지 못했어요.") });
    })
    .finally(() => loading.delete(studentId));
  loading.set(studentId, promise);
  return promise;
}

async function mutate(studentId: string, optimistic: Scrap[], send: () => Promise<unknown>, failMessage: string) {
  setState(studentId, { scraps: optimistic, actionError: null });
  try {
    await send();
  } catch (e) {
    setState(studentId, { actionError: message(e, failMessage) });
    await loadScraps(studentId, true);
  }
}

/** 저장돼 있으면 빼고, 없으면 저장한다. 바뀐 뒤의 상태(저장됨 = true)를 바로 돌려준다 */
export function toggleScrap(studentId: string, scholarshipId: string): boolean {
  const current = getState(studentId).scraps;
  const exists = current.some((s) => s.scholarship_id === scholarshipId);
  if (exists) {
    void mutate(
      studentId,
      current.filter((s) => s.scholarship_id !== scholarshipId),
      () => scrapApi.remove(studentId, scholarshipId),
      "관심 공고에서 빼지 못했어요. 잠시 뒤 다시 눌러 주세요.",
    );
  } else {
    const added: Scrap = { scholarship_id: scholarshipId, saved_at: new Date().toISOString(), alert_enabled: false };
    void mutate(
      studentId,
      [added, ...current],
      async () => {
        const res = await scrapApi.save(studentId, scholarshipId);
        const saved = { ...added, saved_at: res.scraped_at ?? added.saved_at, alert_enabled: res.alert_enabled ?? false };
        setState(studentId, { scraps: getState(studentId).scraps.map((s) => (s.scholarship_id === scholarshipId ? saved : s)) });
      },
      "관심 공고에 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
    );
  }
  return !exists;
}

export function setScrapAlert(studentId: string, scholarshipId: string, enabled: boolean) {
  const current = getState(studentId).scraps;
  void mutate(
    studentId,
    current.some((s) => s.scholarship_id === scholarshipId)
      ? current.map((s) => (s.scholarship_id === scholarshipId ? { ...s, alert_enabled: enabled } : s))
      : [{ scholarship_id: scholarshipId, saved_at: new Date().toISOString(), alert_enabled: enabled }, ...current],
    () => scrapApi.save(studentId, scholarshipId, enabled),
    "마감 알림 설정을 바꾸지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  );
}

export function useScraps(studentId: string | null) {
  const state = useSyncExternalStore(subscribe, () => (studentId ? getState(studentId) : IDLE));
  useEffect(() => {
    if (studentId) void loadScraps(studentId);
  }, [studentId]);

  const { scraps } = state;
  const isScrapped = useCallback((id: string) => scraps.some((s) => s.scholarship_id === id), [scraps]);
  const scrapOf = useCallback((id: string) => scraps.find((s) => s.scholarship_id === id) ?? null, [scraps]);
  const toggle = useCallback((id: string) => (studentId ? toggleScrap(studentId, id) : false), [studentId]);
  const setAlert = useCallback(
    (id: string, enabled: boolean) => {
      if (studentId) setScrapAlert(studentId, id, enabled);
    },
    [studentId],
  );
  const reload = useCallback(() => (studentId ? loadScraps(studentId, true) : Promise.resolve()), [studentId]);

  return {
    scraps,
    loading: state.status === "idle" || state.status === "loading",
    error: state.error,
    actionError: state.actionError,
    isScrapped,
    scrapOf,
    toggle,
    setAlert,
    reload,
  };
}
