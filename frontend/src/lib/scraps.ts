/**
 * 관심 공고(스크랩): 학생이 저장한 공고 목록.
 *
 * - 지금은 이 브라우저의 localStorage에만 저장한다 (학생별). 스크랩 API가 생기면 이 파일의
 *   read/write만 API 호출로 바꾸면 되도록, 화면은 `useScraps` 훅만 쓴다.
 * - 같은 탭의 여러 컴포넌트(카드 버튼, 관심 공고 화면)와 다른 탭이 함께 갱신되도록 구독을 지원한다.
 */
import { useCallback, useSyncExternalStore } from "react";

export interface Scrap {
  scholarship_id: string;
  saved_at: string;
  /** 마감 알림(D-7·D-1) 켜짐. 기본 꺼짐, 학생이 직접 켠다 */
  alert_enabled: boolean;
}

const PREFIX = "ssa.scraps.v1";
const CHANGE_EVENT = "ssa:scraps-changed";
const EMPTY: Scrap[] = [];

function storageKey(studentId: string) {
  return `${PREFIX}:${studentId}`;
}

function parse(raw: string | null): Scrap[] {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    return parsed
      .filter((x): x is Scrap => typeof x === "object" && x !== null && typeof x.scholarship_id === "string" && typeof x.saved_at === "string")
      // 알림 설정이 생기기 전에 저장한 기록은 꺼짐으로 읽는다
      .map((x) => ({ ...x, alert_enabled: x.alert_enabled === true }));
  } catch {
    return EMPTY;
  }
}

function readRaw(studentId: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(studentId));
  } catch {
    return null;
  }
}

// useSyncExternalStore는 같은 값이면 같은 참조를 돌려줘야 해서, 원문 문자열 기준으로 캐시한다.
const cache = new Map<string, { raw: string | null; value: Scrap[] }>();

export function readScraps(studentId: string): Scrap[] {
  const raw = readRaw(studentId);
  const hit = cache.get(studentId);
  if (hit && hit.raw === raw) return hit.value;
  const value = parse(raw);
  cache.set(studentId, { raw, value });
  return value;
}

function writeScraps(studentId: string, scraps: Scrap[]) {
  try {
    const key = storageKey(studentId);
    if (scraps.length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(scraps));
  } catch {
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function toggleScrap(studentId: string, scholarshipId: string): boolean {
  const current = readScraps(studentId);
  const exists = current.some((s) => s.scholarship_id === scholarshipId);
  writeScraps(
    studentId,
    exists
      ? current.filter((s) => s.scholarship_id !== scholarshipId)
      : [{ scholarship_id: scholarshipId, saved_at: new Date().toISOString(), alert_enabled: false }, ...current],
  );
  return !exists;
}

export function setScrapAlert(studentId: string, scholarshipId: string, enabled: boolean) {
  writeScraps(
    studentId,
    readScraps(studentId).map((s) => (s.scholarship_id === scholarshipId ? { ...s, alert_enabled: enabled } : s)),
  );
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useScraps(studentId: string | null) {
  const scraps = useSyncExternalStore(subscribe, () => (studentId ? readScraps(studentId) : EMPTY));
  const isScrapped = useCallback((id: string) => scraps.some((s) => s.scholarship_id === id), [scraps]);
  const toggle = useCallback((id: string) => (studentId ? toggleScrap(studentId, id) : false), [studentId]);
  const scrapOf = useCallback((id: string) => scraps.find((s) => s.scholarship_id === id) ?? null, [scraps]);
  const setAlert = useCallback(
    (id: string, enabled: boolean) => {
      if (studentId) setScrapAlert(studentId, id, enabled);
    },
    [studentId],
  );
  return { scraps, isScrapped, scrapOf, toggle, setAlert };
}
