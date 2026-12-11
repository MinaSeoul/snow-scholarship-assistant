/**
 * 본인 확인 체크: 판정 결과의 "확인할 정보"(check_items)를 학생이 직접 확인했다고 표시한 기록.
 *
 * - 서버 판정(status)은 바꾸지 않는다. 다 체크하면 화면에서만 "지원 가능"으로 보여 준다.
 * - 이 브라우저의 localStorage에만 저장한다 (학생·공고별). 다시 로그인해도 유지되고, 다른 브라우저에는 없다.
 * - 키는 check_items 문구라서 공고 조건이나 학생 정보가 바뀌어 문구가 달라지면 그 항목은 다시 체크해야 한다.
 */

import type { ScholarshipStatus } from "@/lib/constants";

const PREFIX = "ssa.self-check.v1";

function storageKey(studentId: string, scholarshipId: string) {
  return `${PREFIX}:${studentId}:${scholarshipId}`;
}

/** check_items 순서대로 체크 키. 같은 문구가 여러 번 나오면(예: "현재 학기 정보 없음" 두 개) #2, #3을 붙인다. */
export function checkKeys(checkItems: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return checkItems.map((item) => {
    const n = (seen.get(item) ?? 0) + 1;
    seen.set(item, n);
    return n === 1 ? item : `${item}#${n}`;
  });
}

export function readChecks(studentId: string, scholarshipId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(storageKey(studentId, scholarshipId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeChecks(studentId: string, scholarshipId: string, checked: ReadonlySet<string>) {
  try {
    const key = storageKey(studentId, scholarshipId);
    if (checked.size === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify([...checked]));
  } catch {
    // 저장소를 못 쓰는 환경(시크릿 모드 등)에서는 이 화면에서만 유지된다.
  }
}

export interface CheckProgress {
  keys: string[];
  done: number;
  total: number;
  /** 확인할 정보가 1개 이상이고 모두 체크함 */
  complete: boolean;
}

export function checkProgress(checkItems: readonly string[], checked: ReadonlySet<string>): CheckProgress {
  const keys = checkKeys(checkItems);
  const done = keys.filter((key) => checked.has(key)).length;
  return { keys, done, total: keys.length, complete: keys.length > 0 && done === keys.length };
}

interface Judged {
  scholarship_id: string;
  status: string;
  check_items?: readonly string[] | null;
}

export function effectiveStatus(studentId: string | null | undefined, item: Judged): ScholarshipStatus {
  const status = item.status as ScholarshipStatus;
  if (!studentId || status !== "needs_check") return status;
  return checkProgress(item.check_items ?? [], readChecks(studentId, item.scholarship_id)).complete ? "eligible" : status;
}
