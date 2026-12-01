/**
 * 관리자 검수: 서버 `/admin` API의 데이터 모양, 라벨, 화면용 훅.
 *
 * - 공고마다 검수 상태, 승인본, 수정 중인 초안, 마지막 확인 시각, 변경 이력을 서버가 가진다.
 * - 학생 화면·판정·챗봇에는 승인본이 있는 공고(승인·변경됨)만 보인다. 서버가 학생 API에 바로 반영한다.
 * - 확인 필요로 숨긴 공고는 수정만으로는 다시 보이지 않고, 승인해야 보인다 (서버 규칙).
 * - 서버는 조건의 기준값 글자만 고칠 수 있다 (조건 추가·삭제, 원문 근거·조건 종류는 못 고침).
 */
import { useCallback, useEffect, useState } from "react";
import { adminApi, ApiError, type AdminDetailResponse, type AdminListResponse, type ScholarshipDetail } from "@/api/client";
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
  needs_check: "확인이 필요하다고 표시한 공고예요. 학생 화면에서 숨겨요. 고친 뒤 승인해야 다시 보여요.",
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
  /** 공고 모델에 아직 없는 필드라 서버가 저장만 하고 학생 화면에는 적용하지 않는다 */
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
  id: number | null;
  at: string;
  by: string;
  action: HistoryAction;
  note?: string | null;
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

/** 학생 화면·챗봇에 보이는 상태 (승인본이 있음) */
export function isVisibleToStudents(state: ReviewState): boolean {
  return state === "approved" || state === "changed";
}

export function errorMessage(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

/** 검수 대기열 (모든 공고와 상태) */
export function useAdminList() {
  const [data, setData] = useState<AdminListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setError(null);
    try {
      setData(await adminApi.list());
    } catch (e) {
      setError(errorMessage(e, "공고 목록을 불러오지 못했어요."));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload };
}

/** 공고 하나의 기본 공고와 검수 기록. 저장·승인 응답으로 바로 바꿀 수 있게 setDetail을 함께 준다 */
export function useAdminDetail(id: string) {
  const [detail, setDetail] = useState<AdminDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setError(null);
    try {
      setDetail(await adminApi.get(id));
    } catch (e) {
      setError(errorMessage(e, "공고를 불러오지 못했어요."));
    }
  }, [id]);
  useEffect(() => {
    setDetail(null);
    void reload();
  }, [reload]);
  return { detail, setDetail, error, reload };
}
