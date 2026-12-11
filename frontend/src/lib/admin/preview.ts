/**
 * 관리자의 학생 화면: 특정 학생 없이 "모든 학생에게 공통으로 보이는" 공고 화면을 만든다.
 * 개인별 자격 판정(지원 가능/확인 필요/미충족)은 빼고, 학생 API(`/scholarships/{id}`)가 돌려주는
 * 승인본 내용만 보여 준다. 승인본 적용과 숨김은 서버가 한다.
 */
import type { ScholarshipDetail } from "@/api/client";
import { FIELD_LABELS } from "@/lib/constants";
import { conditionTopic, conditionValueText, type EditableFields } from "./store";

export const CONDITION_TYPE_LABELS = { required: "필수", exclude: "제외", preferred: "우대" } as const;

export const OP_LABELS: Record<string, string> = {
  ">=": "이상", "<=": "이하", "==": "일치", in: "중 하나", not_in: "해당 없음", bool: "여부", manual: "직접 확인",
};

export function conditionSuffix(c: { field?: string; op: string; unit?: string | null }): string | null {
  if (c.op === "not_in") return "제외";
  const unit = c.unit?.trim() ?? "";
  const topic = conditionTopic(c);
  const [, head, note] = topic ? ["", topic.unit, topic.note] : /^([^(]*)(.*)$/s.exec(unit) ?? ["", unit, ""];
  if (c.op === "==") return [head.trim(), note].filter(Boolean).join(" ") || null;
  if (c.op !== ">=" && c.op !== "<=") return null;
  const bound = OP_LABELS[c.op];
  if (unit.includes("만점")) return `${bound} (${unit})`;
  return [head.trim(), bound, note].filter(Boolean).join(" ");
}

export function isAttachedSuffix(suffix: string): boolean {
  return /^(세|점|번째|학점|학년|학기|분위|구간)/.test(suffix);
}

/**
 * 조건 한 줄. 예) "현재 학년 2학년 이상", "전체 평점 3.5 이상 (4.5 만점)", "학적: 재학, 휴학 중 하나".
 * 직접 확인 조건은 기준 문구 그대로.
 */
export function conditionText(s: ScholarshipDetail, index: number, fields: EditableFields): string {
  const c = s.conditions?.[index];
  const value = fields.conditions[index] ?? conditionValueText(c?.value);
  const topic = c ? conditionTopic(c) : null;
  if (!c || c.op === "manual" || (c.field === "other" && !topic)) return value || c?.evidence || "";
  const field = topic?.label ?? FIELD_LABELS[c.field] ?? c.field;
  const suffix = conditionSuffix(c);
  switch (c.op) {
    case ">=":
    case "<=":
    case "==":
      return `${field}${c.op === "==" ? ":" : ""} ${value}${suffix ? `${isAttachedSuffix(suffix) ? "" : " "}${suffix}` : ""}`;
    case "in":
      return `${field}: ${value} 중 하나`;
    case "not_in":
      return `${field}: ${value} 제외`;
    default:
      return `${field}: ${value}`;
  }
}

function kstToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export interface PreviewDday {
  label: string;
  closed: boolean;
  deadline: string;
}

/** 편집 값("YYYY-MM-DDTHH:mm", 한국 시간)으로 D-day 계산. 서버 /dday와 같은 날짜 단위 규칙 */
export function ddayFor(value: string): PreviewDday | null {
  if (!value) return null;
  const closed = Date.now() > Date.parse(value.length === 10 ? `${value}T23:59:59+09:00` : `${value}:00+09:00`);
  const days = dayNumber(value.slice(0, 10)) - dayNumber(kstToday());
  const label = closed ? "마감" : days <= 0 ? "D-DAY" : `D-${days}`;
  return { label, closed, deadline: value.replace("T", " ") };
}

export function nextPreviewDeadline(fields: EditableFields): PreviewDday | null {
  const all = [fields.deadline_school, fields.deadline_foundation].map(ddayFor).filter((d): d is PreviewDday => d !== null);
  const open = all.filter((d) => !d.closed).sort((a, b) => a.deadline.localeCompare(b.deadline));
  if (open.length > 0) return open[0];
  return all.sort((a, b) => b.deadline.localeCompare(a.deadline))[0] ?? null;
}
