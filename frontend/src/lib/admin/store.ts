/**
 * 관리자 검수: 서버 `/admin` API의 데이터 모양, 라벨, 화면용 훅.
 *
 * - 공고마다 검수 상태, 승인본, 수정 중인 초안, 마지막 확인 시각, 변경 이력을 서버가 가진다.
 * - 학생 화면·판정·챗봇에는 승인본이 있는 공고(승인·변경됨)만 보인다. 서버가 학생 API에 바로 반영한다.
 * - 확인 필요로 숨긴 공고는 수정만으로는 다시 보이지 않고, 승인해야 보인다 (서버 규칙).
 * - 서버는 조건의 기준값 글자만 고칠 수 있다 (조건 추가·삭제, 원문 근거·조건 종류는 못 고침).
 */
import type { DocumentEntry } from "@/components/admin/DocumentsInput";
import { METHOD_LABELS, RECOMMENDATION_LABELS, SOURCE_LABELS, type Method, type RecommendationNeed } from "@/components/admin/NoticeFields";
import { useCallback, useEffect, useState } from "react";
import { adminApi, ApiError, type AdminDetailResponse, type AdminListResponse, type ExtraNote, type PostAward, type ScholarshipDetail } from "@/api/client";
import { postAwardItems, postAwardText } from "@/lib/postAward";
import { FIELD_LABELS } from "@/lib/constants";

export type ReviewState = "pending" | "approved" | "changed" | "needs_check";

export const REVIEW_STATE_LABELS: Record<ReviewState, string> = {
  pending: "임시저장",
  approved: "학생 공개",
  changed: "임시저장",
  needs_check: "학생 숨김",
};

export type ReviewTab = "draft" | "needs_check" | "approved";

export const REVIEW_TAB_ORDER: ReviewTab[] = ["approved", "needs_check", "draft"];

export const TAB_STATES: Record<ReviewTab, ReviewState[]> = {
  draft: ["pending", "changed"],
  needs_check: ["needs_check"],
  approved: ["approved"],
};

export const REVIEW_TAB_HINTS: Record<ReviewTab, string> = {
  draft: "임시저장한 내용이 아직 학생에게 안 보이는 공고",
  approved: "학생 화면에 보이는 공고",
  needs_check: "학생 화면에서 숨긴 공고",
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
  rolling?: boolean | null;
  submit_url: string;
  contact_email: string;
  contact_phone: string;
  notice_text: string;
  extra_notes: ExtraNote[];
  post_award?: PostAward[] | null;
  documents?: DocumentEntry[] | null;
  source?: ScholarshipDetail["source"] | null;
  category?: ScholarshipDetail["category"] | null;
  source_url?: string | null;
  method?: Method | "" | null;
  recommendation?: RecommendationNeed | null;
  recommendation_from?: string | null;
  /** 조건 순서대로 기준값 (목록은 ", "로 이어 씀) */
  conditions: string[];
}

export interface ChangeItem {
  key: string;
  label: string;
  before: string;
  after: string;
}

export type HistoryAction = "register" | "edit" | "approve" | "flag" | "discard";

export const HISTORY_ACTION_LABELS: Record<HistoryAction, string> = {
  register: "직접 등록",
  edit: "임시저장",
  approve: "공개·반영",
  flag: "숨기기",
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
  const timeUnknown = /T\d{2}:\d{2}:(?!00)\d{2}/.test(value);
  return withTime && !timeUnknown ? value.slice(0, 16) : value.slice(0, 10);
}

export function conditionValueText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "예" : "아니요";
  return String(value);
}

export function documentEntries(s: ScholarshipDetail): DocumentEntry[] {
  return (s.documents ?? []).map((d) => ({ name: d.name, required: d.required ?? true }));
}

function documentsText(items: DocumentEntry[]): string {
  return [true, false]
    .map((required) => [required ? "필수" : "선택", items.filter((d) => d.required === required).map((d) => d.name.trim()).filter(Boolean).join(", ")])
    .filter(([, names]) => names)
    .map(([label, names]) => `${label}: ${names}`)
    .join("\n");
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
    rolling: s.rolling ?? false,
    submit_url: s.application?.submit_url ?? "",
    contact_email: s.contact_email ?? "",
    contact_phone: s.contact_phone ?? "",
    notice_text: s.notice_text ?? "",
    extra_notes: s.extra_notes ?? [],
    post_award: s.post_award ?? null,
    documents: documentEntries(s),
    source: s.source,
    category: s.category,
    source_url: s.source_url ?? "",
    method: s.application?.method ?? "",
    recommendation: s.application?.recommendation?.required == null ? "" : s.application.recommendation.required ? "yes" : "no",
    recommendation_from: s.application?.recommendation?.from ?? "",
    conditions: (s.conditions ?? []).map((c) => conditionValueText(c.value)),
  };
}

const OTHER_TOPICS: Record<string, { label: string; unit: string }> = {
  "세": { label: "나이", unit: "세" },
  "자녀 순위": { label: "자녀 순위", unit: "번째" },
  "백분위 점수": { label: "백분위 점수", unit: "점" },
};

export function conditionTopic(c: { field?: string; op: string; unit?: string | null }): { label: string; unit: string; note: string } | null {
  if (c.field !== "other" || c.op === "manual") return null;
  const [, head = "", note = ""] = /^([^(]*)(.*)$/s.exec(c.unit?.trim() ?? "") ?? [];
  if (!head.trim()) return null;
  return { ...(OTHER_TOPICS[head.trim()] ?? { label: head.trim(), unit: "" }), note };
}

export function conditionLabel(s: ScholarshipDetail, index: number): string {
  const c = s.conditions?.[index];
  const field = c ? (c.field === "other" ? conditionTopic(c)?.label ?? "기타 조건" : FIELD_LABELS[c.field] ?? c.field) : "조건";
  return field;
}

const SCALAR_LABELS: Record<Exclude<keyof EditableFields, "conditions" | "extra_notes" | "post_award" | "documents" | "rolling" | OptionalKey>, string> = {
  name: "공고명",
  organization: "기관",
  amount: "지원 금액",
  quota: "선발 규모",
  recruit_start: "모집 시작",
  deadline_school: "교내 마감",
  deadline_foundation: "재단 마감",
  announce_at: "발표일",
  submit_url: "제출처 링크",
  contact_email: "제출·문의 이메일",
  contact_phone: "문의 전화",
  notice_text: "공고 본문",
};

type OptionalKey = "source" | "category" | "source_url" | "method" | "recommendation" | "recommendation_from";

const OPTIONAL_LABELS: { key: OptionalKey; label: string; show: (value: string) => string }[] = [
  { key: "source", label: "구분", show: (v) => SOURCE_LABELS[v as keyof typeof SOURCE_LABELS] ?? v },
  { key: "category", label: "유형", show: (v) => v },
  { key: "source_url", label: "공고 원문 링크", show: (v) => v },
  { key: "method", label: "제출 방법", show: (v) => METHOD_LABELS[v as Method] ?? "" },
  { key: "recommendation", label: "추천서", show: (v) => RECOMMENDATION_LABELS[v as RecommendationNeed] ?? "" },
  { key: "recommendation_from", label: "추천인", show: (v) => v },
];

function notesText(notes: ExtraNote[]): string {
  return notes.filter((n) => n.text.trim()).map((n) => `[${n.kind}] ${n.text.trim()}`).join("\n");
}

export function diffFields(before: EditableFields, after: EditableFields, scholarship: ScholarshipDetail): ChangeItem[] {
  const changes: ChangeItem[] = [];
  for (const key of Object.keys(SCALAR_LABELS) as (keyof typeof SCALAR_LABELS)[]) {
    if (before[key].trim() !== after[key].trim()) {
      changes.push({ key, label: SCALAR_LABELS[key], before: before[key], after: after[key] });
    }
  }
  const oldRolling = before.rolling ?? scholarship.rolling ?? false;
  const newRolling = after.rolling ?? scholarship.rolling ?? false;
  if (oldRolling !== newRolling) {
    changes.push({ key: "rolling", label: "연중 수시 모집", before: conditionValueText(oldRolling), after: conditionValueText(newRolling) });
  }
  const oldNotes = notesText(before.extra_notes);
  const newNotes = notesText(after.extra_notes);
  if (oldNotes !== newNotes) changes.push({ key: "extra_notes", label: "기타 확인 사항", before: oldNotes, after: newNotes });
  const oldPost = postAwardText(before.post_award ?? postAwardItems(scholarship));
  const newPost = postAwardText(after.post_award ?? postAwardItems(scholarship));
  if (oldPost !== newPost) changes.push({ key: "post_award", label: "받은 뒤 지킬 것", before: oldPost, after: newPost });
  const base = fieldsFromScholarship(scholarship);
  for (const { key, label, show } of OPTIONAL_LABELS) {
    const b = show(String(before[key] ?? base[key] ?? "")).trim();
    const a = show(String(after[key] ?? base[key] ?? "")).trim();
    if (b !== a) changes.push({ key, label, before: b, after: a });
  }
  const oldDocs = documentsText(before.documents ?? documentEntries(scholarship));
  const newDocs = documentsText(after.documents ?? documentEntries(scholarship));
  if (oldDocs !== newDocs) changes.push({ key: "documents", label: "제출 서류", before: oldDocs, after: newDocs });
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

export function historyLabel(history: HistoryEntry[], index: number, publishedAtFirst: boolean): string {
  const entry = history[index];
  if (entry.action !== "approve") return HISTORY_ACTION_LABELS[entry.action];
  const previous = history.slice(index + 1).find((h) => h.action === "approve" || h.action === "flag" || h.action === "register");
  if (previous?.action === "flag") return "다시 공개";
  if (previous?.action !== "approve" && !publishedAtFirst) return "공개";
  return entry.changes.length > 0 ? "수정 반영" : "확인 완료";
}
