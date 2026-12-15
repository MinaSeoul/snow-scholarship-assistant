/**
 * 관리자 검수: 서버 `/admin` API의 데이터 모양, 라벨, 화면용 훅.
 *
 * - 공고마다 검수 상태, 승인본, 수정 중인 초안, 마지막 확인 시각, 변경 이력을 서버가 가진다.
 * - 학생 화면·판정·챗봇에는 승인본이 있는 공고(승인·변경됨)만 보인다. 서버가 학생 API에 바로 반영한다.
 * - 확인 필요로 숨긴 공고는 수정만으로는 다시 보이지 않고, 승인해야 보인다 (서버 규칙).
 * - 조건은 기준값을 고치고, condition_list로 추가·삭제·종류를 바꿀 수 있다 (원래 조건의 원문 근거는 그대로).
 */
import type { DocumentEntry } from "@/components/admin/DocumentsInput";
import type { FormEntry } from "@/components/admin/FormsEditor";
import type { PrepInfo } from "@/components/admin/PrepEditor";
import { METHOD_LABELS, RECOMMENDATION_LABELS, SOURCE_LABELS, type Method, type RecommendationNeed } from "@/components/admin/NoticeFields";
import { useCallback, useEffect, useState } from "react";
import { adminApi, ApiError, type AdminDetailResponse, type AdminListResponse, type ExtraNote, type PostAward, type ScholarshipDetail } from "@/api/client";
import { postAwardItems, postAwardText } from "@/lib/postAward";
import { FIELD_LABELS } from "@/lib/constants";
import { weightPercent } from "@/lib/utils";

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
  forms?: FormEntry[] | null;
  prep?: PrepInfo | null;
  file_labels?: Record<string, string> | null;
  group_id?: string | null;
  posted_at?: string | null;
  source?: ScholarshipDetail["source"] | null;
  category?: ScholarshipDetail["category"] | null;
  source_url?: string | null;
  method?: Method | "" | null;
  recommendation?: RecommendationNeed | null;
  recommendation_from?: string | null;
  /** 조건 순서대로 기준값 (목록은 ", "로 이어 씀) */
  conditions: string[];
  condition_list?: ConditionEdit[] | null;
}

export interface ConditionEdit {
  source?: number | null;
  type: "required" | "exclude" | "preferred";
  text: string;
}

export function conditionItems(fields: EditableFields, s: ScholarshipDetail): ConditionEdit[] {
  return fields.condition_list ?? (s.conditions ?? []).map((c, i) => ({ source: i, type: c.type, text: fields.conditions[i] ?? "" }));
}

const CONDITION_TYPE_NAMES = { required: "필수", exclude: "제외", preferred: "우대" } as const;

function conditionLines(fields: EditableFields, s: ScholarshipDetail): string {
  return conditionItems(fields, s)
    .filter((c) => c.source != null || c.text.trim())
    .map((c) => `[${CONDITION_TYPE_NAMES[c.type]}] ${c.text.trim()}`)
    .join("\n");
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

export function formEntries(s: ScholarshipDetail): FormEntry[] {
  return (s.application?.forms ?? []).map((f) => ({
    name: f.name,
    required: f.required ?? true,
    file: f.raw_file ? f.raw_file.split("/").pop() ?? null : null,
    download_url: f.download_url ?? null,
  }));
}

export function prepOf(s: ScholarshipDetail): PrepInfo {
  const app = s.application;
  return {
    purpose: s.purpose ?? "",
    evaluation_points: s.evaluation_points ?? [],
    evaluation: (app?.evaluation ?? []).map((e) => ({ item: e.item, weight: e.weight ?? null })),
    essays: (app?.essays ?? []).map((e) => ({ title: e.title ?? "", prompt: e.prompt, summary: e.summary ?? "", limit: e.limit ?? "" })),
    writing_rules: app?.writing_rules ?? [],
    ai_policy: app?.ai_policy ?? "",
  };
}

const trimLines = (items: string[]) => items.map((line) => line.trim()).filter(Boolean).join("\n");

const PREP_LABELS: { key: keyof PrepInfo; label: string; show: (p: PrepInfo) => string }[] = [
  { key: "purpose", label: "장학 취지", show: (p) => p.purpose.trim() },
  { key: "evaluation_points", label: "평가 요소", show: (p) => trimLines(p.evaluation_points) },
  { key: "evaluation", label: "평가 항목·배점", show: (p) => p.evaluation.filter((e) => e.item.trim()).map((e) => `${e.item.trim()}${e.weight == null ? "" : ` (${weightPercent(e.weight)}%)`}`).join("\n") },
  {
    key: "essays",
    label: "자기소개서 문항",
    show: (p) => p.essays.filter((e) => e.prompt.trim()).map((e) => [e.title?.trim() && `[${e.title.trim()}]`, e.prompt.trim(), e.limit?.trim() && `(${e.limit.trim()})`].filter(Boolean).join(" ")).join("\n"),
  },
  { key: "writing_rules", label: "작성 규칙", show: (p) => trimLines(p.writing_rules) },
  { key: "ai_policy", label: "AI 활용 규정", show: (p) => p.ai_policy.trim() },
];

function labelsText(labels: Record<string, string>): string {
  return Object.entries(labels)
    .map(([name, label]) => [name, label.trim()] as const)
    .filter(([, label]) => label)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, label]) => `${name} → ${label}`)
    .join("\n");
}

function formsText(items: FormEntry[]): string {
  return items
    .filter((f) => f.name.trim())
    .map((f) => [`[${f.required ? "필수" : "선택"}] ${f.name.trim()}`, f.file && `(${f.file})`, f.download_url?.trim()].filter(Boolean).join(" "))
    .join("\n");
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
    forms: formEntries(s),
    prep: prepOf(s),
    file_labels: s.file_labels ?? {},
    group_id: s.group_id,
    posted_at: s.posted_at ?? "",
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

const SCALAR_LABELS: Record<Exclude<keyof EditableFields, "conditions" | "condition_list" | "extra_notes" | "post_award" | "documents" | "forms" | "prep" | "file_labels" | "rolling" | OptionalKey>, string> = {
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

type OptionalKey = "source" | "category" | "source_url" | "method" | "recommendation" | "recommendation_from" | "group_id" | "posted_at";

const OPTIONAL_LABELS: { key: OptionalKey; label: string; show: (value: string) => string }[] = [
  { key: "source", label: "구분", show: (v) => SOURCE_LABELS[v as keyof typeof SOURCE_LABELS] ?? v },
  { key: "category", label: "유형", show: (v) => v },
  { key: "source_url", label: "공고 원문 링크", show: (v) => v },
  { key: "method", label: "제출 방법", show: (v) => METHOD_LABELS[v as Method] ?? "" },
  { key: "recommendation", label: "추천서", show: (v) => RECOMMENDATION_LABELS[v as RecommendationNeed] ?? "" },
  { key: "recommendation_from", label: "추천인", show: (v) => v },
  { key: "group_id", label: "같은 장학 묶음", show: (v) => v },
  { key: "posted_at", label: "공고 게시일", show: (v) => v },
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
  const oldLabels = labelsText(before.file_labels ?? scholarship.file_labels ?? {});
  const newLabels = labelsText(after.file_labels ?? scholarship.file_labels ?? {});
  if (oldLabels !== newLabels) changes.push({ key: "file_labels", label: "파일 이름", before: oldLabels, after: newLabels });
  const oldPrep = before.prep ?? prepOf(scholarship);
  const newPrep = after.prep ?? prepOf(scholarship);
  for (const { key, label, show } of PREP_LABELS) {
    if (show(oldPrep) !== show(newPrep)) changes.push({ key: `prep.${key}`, label, before: show(oldPrep), after: show(newPrep) });
  }
  const oldForms = formsText(before.forms ?? formEntries(scholarship));
  const newForms = formsText(after.forms ?? formEntries(scholarship));
  if (oldForms !== newForms) changes.push({ key: "forms", label: "지원 양식", before: oldForms, after: newForms });
  if (before.condition_list || after.condition_list) {
    const b = conditionLines(before, scholarship);
    const a = conditionLines(after, scholarship);
    if (b !== a) changes.push({ key: "conditions", label: "자격 조건", before: b, after: a });
    return changes;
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

export function historyLabel(history: HistoryEntry[], index: number, publishedAtFirst: boolean): string {
  const entry = history[index];
  if (entry.action !== "approve") return HISTORY_ACTION_LABELS[entry.action];
  const previous = history.slice(index + 1).find((h) => h.action === "approve" || h.action === "flag" || h.action === "register");
  if (previous?.action === "flag") return "다시 공개";
  if (previous?.action !== "approve" && !publishedAtFirst) return "공개";
  return entry.changes.length > 0 ? "수정 반영" : "확인 완료";
}
