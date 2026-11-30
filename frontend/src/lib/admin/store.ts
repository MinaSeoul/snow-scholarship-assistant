/**
 * 관리자 검수 저장소 (시연용, 이 브라우저 localStorage).
 *
 * 관리자 API(백엔드)가 나오기 전까지 화면을 먼저 만들기 위한 임시 저장소다. 화면은 이 파일의 함수와
 * `useAdminRecords`만 쓰므로, API가 생기면 이 파일 안쪽만 API 호출로 바꾸면 된다.
 *
 * - 공고마다 검수 상태, 승인본, 수정 중인 초안, 마지막 확인 시각, 변경 이력을 가진다.
 * - 기록이 없는 공고는 서버 공고 JSON의 review 값을 그대로 쓴다 (approved → 승인).
 * - 학생 화면은 승인본이 있는 공고(승인·변경됨)만 보여 준다. 미검수·확인 필요는 숨긴다.
 * - 한계: 여기서 고친 값은 아직 서버 판정·D-day에는 반영되지 않는다 (서버 저장 API가 필요).
 */
import { useSyncExternalStore } from "react";
import type { ScholarshipDetail } from "@/api/client";
import { FIELD_LABELS } from "@/lib/constants";

export type ReviewState = "pending" | "approved" | "changed" | "needs_check";

export const REVIEW_STATE_LABELS: Record<ReviewState, string> = {
  pending: "미검수",
  approved: "승인",
  changed: "변경됨",
  needs_check: "확인 필요",
};

export const REVIEW_STATE_HINTS: Record<ReviewState, string> = {
  pending: "아직 승인하지 않은 공고예요. 학생 화면에 보이지 않아요.",
  approved: "승인한 내용이 학생 화면과 챗봇에 보여요.",
  changed: "승인 후 수정한 내용이 있어요. 다시 승인하기 전까지 학생에게는 이전 승인본이 보여요.",
  needs_check: "확인이 필요하다고 표시한 공고예요. 학생 화면에서 숨겨요.",
};

/** 관리자가 고칠 수 있는 값. 날짜는 한국 시간 기준 "YYYY-MM-DDTHH:mm", 발표일은 "YYYY-MM-DD" */
export interface EditableFields {
  name: string;
  organization: string;
  amount: string;
  quota: string;
  recruit_start: string;
  deadline_school: string;
  deadline_foundation: string;
  announce_at: string;
  submit_url: string;
  /** 모델에 아직 없는 필드 (백엔드·데이터 담당과 추가 예정) */
  contact_email: string;
  contact_phone: string;
  /** 조건 순서대로 기준값 (목록은 ", "로 이어 씀) */
  conditions: string[];
}

export interface ChangeItem {
  key: string;
  label: string;
  before: string;
  after: string;
}

export type HistoryAction = "edit" | "approve" | "flag" | "discard";

export const HISTORY_ACTION_LABELS: Record<HistoryAction, string> = {
  edit: "수정",
  approve: "승인",
  flag: "확인 필요 표시",
  discard: "수정 취소",
};

export interface HistoryEntry {
  id: string;
  at: string;
  by: string;
  action: HistoryAction;
  note?: string;
  changes: ChangeItem[];
}

export interface AdminRecord {
  state: ReviewState;
  /** 학생에게 보이는 승인본. null이면 서버 공고 그대로 */
  approved: EditableFields | null;
  /** 승인 전 수정본. null이면 수정 중인 내용 없음 */
  draft: EditableFields | null;
  last_verified_at: string | null;
  /** 승인할 때 내용이 실제로 바뀐 마지막 시각 (학생 화면 "변경됨" 배지) */
  changed_at: string | null;
  history: HistoryEntry[];
}

export const ADMIN_NAME = "장학팀 관리자";
const CHANGED_BADGE_DAYS = 7;

function toLocalInput(value: string | null | undefined, withTime: boolean): string {
  if (!value) return "";
  // 서버 값은 +09:00 기준이라 그대로 자른다 (formatDeadline과 같은 규칙)
  return withTime ? value.slice(0, 16) : value.slice(0, 10);
}

export function conditionValueText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "예" : "아니요";
  return String(value);
}

export function fieldsFromScholarship(s: ScholarshipDetail): EditableFields {
  return {
    name: s.name,
    organization: s.organization,
    amount: s.amount ?? "",
    quota: s.quota ?? "",
    recruit_start: toLocalInput(s.recruit_start, true),
    deadline_school: toLocalInput(s.deadlines?.school, true),
    deadline_foundation: toLocalInput(s.deadlines?.foundation, true),
    announce_at: toLocalInput(s.announce_at, false),
    submit_url: s.application?.submit_url ?? "",
    contact_email: "",
    contact_phone: "",
    conditions: (s.conditions ?? []).map((c) => conditionValueText(c.value)),
  };
}

export function conditionLabel(s: ScholarshipDetail, index: number): string {
  const c = s.conditions?.[index];
  const field = c ? (c.field === "other" ? "기타 조건" : FIELD_LABELS[c.field] ?? c.field) : "조건";
  return `C${index + 1} ${field}`;
}

const SCALAR_LABELS: Record<Exclude<keyof EditableFields, "conditions">, string> = {
  name: "공고명",
  organization: "기관",
  amount: "지원 금액",
  quota: "선발 규모",
  recruit_start: "모집 시작",
  deadline_school: "교내 마감",
  deadline_foundation: "재단 마감",
  announce_at: "발표일",
  submit_url: "제출처 링크",
  contact_email: "문의 이메일",
  contact_phone: "문의 전화",
};

export function diffFields(before: EditableFields, after: EditableFields, scholarship: ScholarshipDetail): ChangeItem[] {
  const changes: ChangeItem[] = [];
  for (const key of Object.keys(SCALAR_LABELS) as (keyof typeof SCALAR_LABELS)[]) {
    if (before[key].trim() !== after[key].trim()) {
      changes.push({ key, label: SCALAR_LABELS[key], before: before[key], after: after[key] });
    }
  }
  const n = Math.max(before.conditions.length, after.conditions.length);
  for (let i = 0; i < n; i++) {
    const b = before.conditions[i] ?? "";
    const a = after.conditions[i] ?? "";
    if (b.trim() !== a.trim()) changes.push({ key: `conditions.${i}`, label: conditionLabel(scholarship, i), before: b, after: a });
  }
  return changes;
}

const STORAGE_KEY = "ssa.admin.records.v1";
const CHANGE_EVENT = "ssa:admin-records-changed";
type Records = Record<string, AdminRecord>;
const EMPTY: Records = {};
let cache: { raw: string | null; value: Records } = { raw: null, value: EMPTY };

function readAll(): Records {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw === cache.raw) return cache.value;
  let value: Records = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) value = parsed as Records;
  } catch {
    value = EMPTY;
  }
  cache = { raw, value };
  return value;
}

function writeAll(records: Records) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAdminRecords(): Records {
  return useSyncExternalStore(subscribe, readAll);
}

/** 저장된 기록이 없으면 서버 공고의 review 값으로 기본 기록을 만든다. */
export function recordFor(records: Records, id: string, review?: ScholarshipDetail["review"] | null): AdminRecord {
  const stored = records[id];
  if (stored) return stored;
  const approved = !review || review.status === "approved";
  return {
    state: approved ? "approved" : "pending",
    approved: null,
    draft: null,
    last_verified_at: review?.reviewed_at ?? null,
    changed_at: null,
    history: [],
  };
}

/** 학생 화면·챗봇에 보여도 되는 공고인가 (승인본이 있는 상태) */
export function isVisibleToStudents(record: AdminRecord): boolean {
  return record.state === "approved" || record.state === "changed";
}

export function isRecentlyChanged(record: AdminRecord, now = Date.now()): boolean {
  if (!record.changed_at) return false;
  return now - Date.parse(record.changed_at) < CHANGED_BADGE_DAYS * 24 * 60 * 60 * 1000;
}

function entry(action: HistoryAction, changes: ChangeItem[], note?: string): HistoryEntry {
  const at = new Date().toISOString();
  return { id: `${at}-${Math.random().toString(36).slice(2, 8)}`, at, by: ADMIN_NAME, action, note, changes };
}

function update(id: string, review: ScholarshipDetail["review"] | null | undefined, fn: (record: AdminRecord) => AdminRecord) {
  const records = readAll();
  writeAll({ ...records, [id]: fn(recordFor(records, id, review)) });
}

/** 수정본 저장 (아직 학생 화면에는 반영 안 됨). 바뀐 게 없으면 false */
export function saveDraft(s: ScholarshipDetail, fields: EditableFields): boolean {
  const records = readAll();
  const record = recordFor(records, s.id, s.review);
  const base = fieldsFromScholarship(s);
  const changes = diffFields(record.draft ?? record.approved ?? base, fields, s);
  if (changes.length === 0) return false;
  const wasApproved = record.state !== "pending";
  update(s.id, s.review, (r) => ({
    ...r,
    draft: fields,
    state: wasApproved ? "changed" : "pending",
    history: [entry("edit", changes), ...r.history],
  }));
  return true;
}

/** 승인: 수정본(없으면 현재 승인본)을 학생에게 보이는 승인본으로 */
export function approve(s: ScholarshipDetail, note?: string) {
  const base = fieldsFromScholarship(s);
  update(s.id, s.review, (r) => {
    const previous = r.approved ?? base;
    const next = r.draft ?? previous;
    const changes = r.state === "pending" ? [] : diffFields(previous, next, s);
    const now = new Date().toISOString();
    return {
      ...r,
      state: "approved",
      approved: next,
      draft: null,
      last_verified_at: now,
      changed_at: changes.length > 0 ? now : r.changed_at,
      history: [entry("approve", changes, note), ...r.history],
    };
  });
}

/** 확인 필요로 표시: 학생 화면에서 숨긴다 */
export function flag(s: ScholarshipDetail, note: string) {
  update(s.id, s.review, (r) => ({ ...r, state: "needs_check", history: [entry("flag", [], note), ...r.history] }));
}

export function discardDraft(s: ScholarshipDetail) {
  update(s.id, s.review, (r) => ({
    ...r,
    draft: null,
    // 변경됨 → 이전 승인본으로 돌아감. 미검수·확인 필요는 그대로
    state: r.state === "changed" ? "approved" : r.state,
    history: [entry("discard", []), ...r.history],
  }));
}

export function resetAdminRecords() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}
