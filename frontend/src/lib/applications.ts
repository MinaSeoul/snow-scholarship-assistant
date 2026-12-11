/**
 * 나의 장학금: 학생이 지원하기로 한 공고(지원 준비 중)와 결과(수혜 확정·선발되지 않음). 서버 `/applications`에 저장한다.
 *
 * - 관심 공고(lib/scraps.ts)와 따로 저장한다. 관심 공고에서 지원을 시작하면 관심 공고에서 빠지고, 취소하면 돌아간다.
 *   관심 공고를 거치지 않고 바로 지원할 수도 있다. 그래서 시작·취소 뒤에는 관심 공고도 다시 불러온다.
 * - 화면은 `useApplications` 훅만 쓴다. 학생별 목록을 한 번 불러와 메모리에 두고 여러 컴포넌트가 같은 값을 본다.
 * - 바꾸는 요청은 서버 응답으로 목록을 다시 맞춘다 (판정·D-day가 붙은 목록이라 서버 값을 그대로 쓴다).
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ApiError, applicationApi, type ApplicationEntry, type ApplicationPatch } from "@/api/client";
import { loadNotifications } from "@/lib/notifications";
import { loadScraps } from "@/lib/scraps";

export interface ApplicationsState {
  items: ApplicationEntry[];
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  actionError: string | null;
  /** 요청 중인 공고 id */
  busy: string[];
}

const IDLE: ApplicationsState = { items: [], status: "idle", error: null, actionError: null, busy: [] };
const states = new Map<string, ApplicationsState>();
const listeners = new Set<() => void>();
const loading = new Map<string, Promise<void>>();

function getState(studentId: string): ApplicationsState {
  return states.get(studentId) ?? IDLE;
}

function setState(studentId: string, patch: Partial<ApplicationsState>) {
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

export function loadApplications(studentId: string, force = false): Promise<void> {
  const running = loading.get(studentId);
  if (running) return running;
  if (!force && getState(studentId).status === "ready") return Promise.resolve();
  setState(studentId, { status: getState(studentId).status === "ready" ? "ready" : "loading", error: null });
  const promise = applicationApi
    .list(studentId)
    .then((res) => setState(studentId, { items: res.items, status: "ready", error: null }))
    .catch((e) => setState(studentId, { status: "error", error: message(e, "나의 장학금을 불러오지 못했어요.") }))
    .finally(() => loading.delete(studentId));
  loading.set(studentId, promise);
  return promise;
}

/** 요청을 보내고 성공 여부를 바로 돌려준다. 목록(판정·D-day 포함)은 그 뒤에 다시 불러온다 (팝업이 목록을 기다리지 않고 닫히게) */
async function run(studentId: string, scholarshipId: string, send: () => Promise<unknown>, failMessage: string, after?: () => void): Promise<boolean> {
  setState(studentId, { actionError: null, busy: [...getState(studentId).busy, scholarshipId] });
  let ok = false;
  try {
    await send();
    after?.();
    ok = true;
  } catch (e) {
    setState(studentId, { actionError: message(e, failMessage) });
  }
  setState(studentId, { busy: getState(studentId).busy.filter((id) => id !== scholarshipId) });
  void loadApplications(studentId, true);
  return ok;
}

export function useApplications(studentId: string | null) {
  const state = useSyncExternalStore(subscribe, () => (studentId ? getState(studentId) : IDLE));
  useEffect(() => {
    if (studentId) void loadApplications(studentId);
  }, [studentId]);

  const { items, busy } = state;
  const applicationOf = useCallback((id: string) => items.find((a) => a.scholarship_id === id) ?? null, [items]);
  const isBusy = useCallback((id: string) => busy.includes(id), [busy]);

  const start = useCallback(
    (id: string) =>
      studentId
        ? run(studentId, id, () => applicationApi.start(studentId, id), "지원을 시작하지 못했어요. 잠시 뒤 다시 눌러 주세요.", () => void loadScraps(studentId, true))
        : Promise.resolve(false),
    [studentId],
  );
  const cancel = useCallback(
    (id: string) =>
      studentId
        ? run(studentId, id, () => applicationApi.cancel(studentId, id), "지원을 취소하지 못했어요. 잠시 뒤 다시 눌러 주세요.", () => void loadScraps(studentId, true))
        : Promise.resolve(false),
    [studentId],
  );
  const update = useCallback(
    (id: string, patch: ApplicationPatch) =>
      studentId
        ? run(studentId, id, () => applicationApi.update(studentId, id, patch), "저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.", () => {
            // 결과를 입력하면 서버가 수혜 여부 확인 알림을 읽음으로 바꾼다
            if (patch.status) void loadNotifications(studentId);
          })
        : Promise.resolve(false),
    [studentId],
  );
  const reload = useCallback(() => (studentId ? loadApplications(studentId, true) : Promise.resolve()), [studentId]);

  return {
    items,
    loading: state.status === "idle" || state.status === "loading",
    error: state.error,
    actionError: state.actionError,
    applicationOf,
    isBusy,
    start,
    cancel,
    update,
    reload,
  };
}

export const APPLICATION_STATUS_LABELS = {
  applying: "지원 준비 중",
  awarded: "수혜 확정",
  not_awarded: "선발되지 않음",
} as const;

/** 1500000 → "1,500,000원" */
export function formatWon(amount: number | null | undefined): string | null {
  return amount == null ? null : `${amount.toLocaleString("ko-KR")}원`;
}
