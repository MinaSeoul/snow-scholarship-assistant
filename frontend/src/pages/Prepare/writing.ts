/**
 * 지원서 작성 공용 함수와 작성 내용 저장소.
 * 지원 준비 화면(요약 카드)과 작성 화면(/prepare/write)이 같이 쓴다.
 *
 * - 글자 수는 서버(backend/app/services/text_count.py)와 같은 기준으로 센다: NFC 정규화, 줄바꿈 하나, 앞뒤 공백 제거.
 * - 작성 내용은 지금은 이 브라우저(localStorage)에만 저장한다. 서버로 보내지 않는다.
 *   저장은 WritingStorage 어댑터 하나만 거치므로, 나중에 가상 학생별 서버 저장으로 바꿀 때 어댑터만 갈아 끼우면 된다.
 */
import { ApiError, type CriterionFeedback, type ReviewResponse, type ScholarshipDetail } from "@/api/client";

export const REVIEW_MIN = 30; // 서버 /feedback/review 최소 글자 수
export const DRAFT_MAX = 6000; // 서버 ReviewRequest.draft 최대 길이
/**
 * 초안 끝에 문단을 붙인다. 합친 글이 DRAFT_MAX를 넘으면 들어가는 만큼(문장 끝까지)만 붙이고 cut을 true로 돌려준다.
 * 상한을 넘긴 글은 서버 점검(/feedback/review)이 422로 거절하기 때문이다.
 */
export function appendToDraft(current: string, text: string): { value: string; cut: boolean } {
  const base = current.trimEnd();
  const add = text.trim();
  const gap = base ? "\n\n" : "";
  if (base.length + gap.length + add.length <= DRAFT_MAX) return { value: `${base}${gap}${add}`, cut: false };
  const room = DRAFT_MAX - base.length - gap.length;
  if (room < 30) return { value: base, cut: true };
  const head = add.slice(0, room);
  const end = Math.max(head.lastIndexOf("."), head.lastIndexOf("!"), head.lastIndexOf("?"), head.lastIndexOf("。"));
  return { value: `${base}${gap}${end > 0 ? head.slice(0, end + 1) : head}`, cut: true };
}

export const COACH_START = "소재 찾기를 시작할게요.";
/** 「소재 배분」 버튼: 질문을 기다리지 않고, 지금 있는 경험 목록으로 문항마다 소재를 먼저 나눈다 */
/** 소재 찾기 창의 「소재 배분하기」 버튼: 지금까지 나눈 대화와 경험 목록으로 모든 문항에 소재를 나눈다 ('정리해 줘'를 대신함) */
export const COACH_SUMMARIZE = "지금까지 나눈 대화와 내 경험 목록으로 각 문항에 쓸 소재를 소재 배분 형식으로 모든 문항을 정리해 주세요.";
export const COACH_DISTRIBUTE = "질문은 나중에 하고, 지금 있는 내 경험 목록만으로 각 문항에 쓸 소재를 먼저 나눠 주세요. 소재 배분 형식으로 모든 문항을 정리해 주세요.";
export const EXPERIENCES_MAX = 4000; // 서버 CoachRequest.experiences 최대 길이
export const COACH_MESSAGE_MAX = 3000; // 서버 CoachRequest.message 최대 길이 (문단 쓰기 단계의 문단 포함)
export const CARRY_OVER_MAX = 2000; // 서버 CoachRequest.carry_over 최대 길이

/** 피드백 기준 평가 요소. 서버(backend/app/snowchat/messages.py evaluation_criteria)와 같은 규칙:
 *  배점 있는 evaluation → evaluation_points → 배점 없는 evaluation(전형 단계) */
export function feedbackCriteria(s: ScholarshipDetail) {
  const evaluation = s.application?.evaluation ?? [];
  if (evaluation.some((e) => e.weight != null)) {
    return evaluation.map((e) => ({ label: e.item, weight: e.weight != null ? `${Math.round(e.weight * 100)}%` : null }));
  }
  const points = s.evaluation_points ?? [];
  if (points.length > 0) return points.map((point) => ({ label: point, weight: null }));
  return evaluation.map((e) => ({ label: e.item, weight: null }));
}

export type Limit = { min: number | null; max: number | null; unit: "chars" | "bytes" };

/** 분량 표현을 최소·최대로. 서버 text_count.parse_limit과 같은 규칙 ("내외"는 단정하지 않음, "자기소개서"의 "자"는 단위가 아님). */
export function parseLimit(text: string | null | undefined): Limit | null {
  if (!text) return null;
  const m = text.match(/(총|전체|최대|최소)?\s*(\d[\d,]*)\s*(자(?!기)|bytes?|바이트)\s*(이내|이하|이상|내외|미만|초과)?/i);
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, ""));
  const unit = m[3] === "자" ? "chars" : "bytes";
  const suffix = m[4] ?? "";
  if (suffix === "내외") return null;
  if (m[1] === "최소" || suffix === "이상") return { min: n, max: null, unit };
  if (suffix === "초과") return { min: n + 1, max: null, unit };
  if (suffix === "미만") return { min: null, max: n - 1, unit };
  return { min: null, max: n, unit };
}

/** 학생이 분량 칸에 "600"처럼 숫자만 적으면 "600자 이내"로 읽는다 (단위가 없으면 분량으로 해석되지 않아 칩에 숫자만 남는다). */
export function normalizeLimitInput(text: string | null | undefined): string {
  const t = (text ?? "").trim();
  return /^\d[\d,]*$/.test(t) ? `${t}자 이내` : t;
}

export type TotalLimit = Limit & { doc: string; text: string; source: string };

/** 작성 규칙에서 자기소개서·학업계획서 "전체" 분량을 찾는다 (예: "자기소개서: 총 1,500자 이상, 10pt …").
 *  문항별 분량(essays[].limit)과 별개로, 여러 문항을 합친 길이에 대한 규칙이다. */
export function findTotalLimit(rules: string[] | null | undefined): TotalLimit | null {
  for (const rule of rules ?? []) {
    const docMatch = rule.match(/자기\s?소개서|학업\s?계획서|지원서/);
    if (!docMatch) continue;
    const m = rule.match(/(총|전체|최대|최소)?\s*(\d[\d,]*)\s*(자(?!기)|bytes?|바이트)\s*(이내|이하|이상|내외|미만|초과)?/i);
    if (!m) continue;
    const limit = parseLimit(m[0]) ?? { min: null, max: null, unit: m[3] === "자" ? "chars" : "bytes" };
    return { ...limit, doc: docMatch[0].replace(/\s/g, ""), text: m[0].trim(), source: rule };
  }
  return null;
}

/** 전체 분량 문구: "자기소개서 4문항 합계 최소 1,500자" / "학업계획서 합계 최대 2,000바이트". 원문 표기는 title로 따로 보여 준다. */
export function totalLimitLabel(limit: TotalLimit, essayCount: number): string {
  const unit = limit.unit === "bytes" ? "바이트" : "자";
  const scope = `${limit.doc} ${essayCount > 1 ? `${essayCount}문항 ` : ""}합계`;
  if (limit.min != null) return `${scope} 최소 ${limit.min.toLocaleString()}${unit}`;
  if (limit.max != null) return `${scope} 최대 ${limit.max.toLocaleString()}${unit}`;
  return `${scope} ${limit.text}`;
}

/** 전체 분량 진행 문구: "(680자 더 필요)" / "(120자 넘침)" / "(채움)" / "(맞음)" */
export function totalProgressNote(limit: TotalLimit, now: number): { text: string; tone: "check" | "ineligible" | "eligible" } | null {
  const unit = limit.unit === "bytes" ? "바이트" : "자";
  if (limit.max != null && now > limit.max) return { text: `${(now - limit.max).toLocaleString()}${unit} 넘침`, tone: "ineligible" };
  if (limit.min != null && now < limit.min) return { text: `${(limit.min - now).toLocaleString()}${unit} 더 필요`, tone: "check" };
  if (limit.min != null) return { text: "최소 분량 채움", tone: "eligible" };
  if (limit.max != null && now > 0) return { text: "맞음", tone: "eligible" };
  return null;
}

function normalize(text: string): string {
  return text.normalize("NFC").replace(/\r\n?/g, "\n").trim();
}

/** 공백 포함 글자 수 (서버 text_count.count_text와 같은 기준) */
export function countChars(text: string): number {
  return normalize(text).length;
}

/** 공백 제외 글자 수 */
export function countCharsNoSpace(text: string): number {
  return normalize(text).replace(/\s/g, "").length;
}

/** CP949 기준 바이트 수 (서버 text_count.cp949_bytes): 아스키 1바이트, 그 밖(한글 등) 2바이트 */
export function countBytes(text: string): number {
  let n = 0;
  for (const ch of normalize(text)) n += ch.charCodeAt(0) < 128 ? 1 : 2;
  return n;
}

export function measure(text: string, unit: "chars" | "bytes"): number {
  return unit === "bytes" ? countBytes(text) : countChars(text);
}

export type LimitState = "over" | "under" | "ok" | null;

export function limitState(length: number, limit: Limit | null): LimitState {
  if (!limit || (limit.min == null && limit.max == null)) return null;
  if (limit.max != null && length > limit.max) return "over";
  if (limit.min != null && length < limit.min) return "under";
  return "ok";
}

/** 엑셀·시트에서 복사한 탭 구분 표를 입력칸에서도 읽기 쉽게 ' | '로 (서버도 같은 변환을 해요) */
export function tidyExperiences(text: string): string {
  return text.replace(/\t/g, " | ").slice(0, EXPERIENCES_MAX);
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export const CRITERION_STYLES: Record<CriterionFeedback["status"], string> = {
  충족: "border border-eligible-line bg-eligible-soft text-eligible",
  "보완 필요": "border border-brand-line bg-purple-50 text-primary",
  "판단 어려움": "border border-slate-200 bg-slate-100 text-ink-muted",
  "해당 없음": "border border-slate-200 bg-slate-100 text-ink-muted",
  // 글로 판단하는 요소가 아니라 증빙 서류·면접에서 보는 요소 (서버가 요소 이름으로 붙임)
  "서류로 평가": "border border-line bg-white text-ink-sub",
  "면접으로 평가": "border border-line bg-white text-ink-sub",
};

/** 문항이 묻는 주제. 문항 원문이 "지원 동기", "재정 지원 필요성"처럼 짧은 말이면 그것이고, 긴 문장이면 없다. */
export function essayTopic(prompt: string | null | undefined): string | null {
  const t = prompt?.trim() ?? "";
  return t && t.length <= 24 && !/[.?!。]$/.test(t) && !/\s{2,}|\n/.test(t) ? t : null;
}

/** 문항 제목에서 "(자기소개서 양식 4쪽)" 같은 출처 표기를 뗀 짧은 이름 */
export function shortEssayTitle(title: string | null | undefined, index: number): string {
  return title?.replace(/\s*\(.*\)$/, "").trim() || `문항 ${index + 1}`;
}

/* ---------- 소재 배분 (지원서 전체 코치 → 문항 탭 이어받기) ---------- */

/** 전체 범위 코치의 「소재 배분」 답에서 문항 번호별 줄을 모은다. "아직 소재 없음" 줄은 넘기지 않는다.
 *  소재 줄 바로 아래의 「- 구성: 단계(약 N%) → …」 줄(코치 v1.8)은 그 문항에 붙여 초안까지 넘긴다. */
export function parseAllocation(answer: string): Record<number, string> {
  if (!answer.includes("소재 배분")) return {};
  const byEssay: Record<number, string[]> = {};
  let current: number | null = null; // 바로 앞 소재 줄의 문항 번호 (구성 줄을 붙일 곳)
  for (const line of answer.split("\n")) {
    const m = line.match(/^\s*-\s*문항\s*(\d+)/);
    if (m) {
      current = /아직 소재 없음/.test(line) ? null : Number(m[1]);
      if (current !== null) (byEssay[current] ??= []).push(line.trim());
      continue;
    }
    if (current !== null && STRUCTURE_LINE.test(line)) {
      (byEssay[current] ??= []).push(`  - 구성: ${line.replace(STRUCTURE_LINE, "").trim()}`);
      continue;
    }
    if (line.trim()) current = null; // 다른 글이 나오면 문항 묶음이 끝남 (빈 줄은 이어 봄)
  }
  return Object.fromEntries(Object.entries(byEssay).map(([k, lines]) => [Number(k), lines.join("\n").slice(0, CARRY_OVER_MAX)]));
}

/** 소재 배분의 구성 줄 머리: 「  - 구성: 」 (들여쓰기·글머리 없이 와도 받는다) */
const STRUCTURE_LINE = /^\s*(?:[-•]\s*)?구성\s*[:：]\s*/;

/* ---------- 작성 내용 저장소 ---------- */

/** 문항 하나의 작성 내용. 서버 API가 그대로 받을 수 있는 JSON 모양으로 둔다 (나중에 서버 저장으로 옮길 때 그대로 사용). */
export type WritingEssay = {
  draft: string;
  limitOverride: string; // 공고 데이터에 분량이 없을 때 학생이 양식에서 보고 넣은 분량
  plan: string | null; // 소재 찾기에서 받은 소재 메모·글의 구성 (초안 점검의 구성 점검에 사용)
  carryOver: string | null; // 「전체」 소재 배분에서 이 문항에 나뉜 소재
  review: ReviewResponse | null; // 마지막 점검 결과
  reviewedDraft: string | null; // 점검한 초안 (지금 초안과 다르면 "점검 후 수정됨")
};

export type WritingDoc = {
  version: 1;
  updatedAt: string | null;
  essays: Record<number, WritingEssay>; // 문항 번호(0부터). 문항이 없는 공고는 0 하나
  experiences?: string; // 이 공고에서만 더한 경험 목록 (모든 문항 탭이 같이 씀). 파일 자체는 저장하지 않고 변환된 글만
  experiencesFile?: string | null; // 경험 목록을 불러온 파일 이름 (화면 표시용)
  profileOff?: number[]; // 프로필 이력 자료 중 이 공고에서 뺀 자료 id (비어 있으면 전부 포함)
  profileLinesOff?: Record<string, string[]>; // 자료 id → 이 공고에서 뺀 줄. 프로필의 원본은 그대로
  masterOff?: string[]; // 프로필 마스터 자소서 중 이 공고의 초안 만들기에서 뺀 항목 id (비어 있으면 쓴 항목 전부 사용)
};

/** 프로필에 올려 둔 이력 자료 한 건 (서버 /profile/experience-files의 필요한 값만) */
export type ProfileFile = { id: number; name: string; text: string };

/** 코치에 보낼 경험 목록을 합친다: 프로필 이력(뺀 자료·줄 제외) + 이 공고에서 더한 경험. 4,000자(서버 한도)를 넘으면 줄 단위로 자른다. */
export function composeExperiences(
  files: ProfileFile[],
  off: number[] = [],
  linesOff: Record<string, string[]> = {},
  extra = "",
): { text: string; total: number; truncated: boolean } {
  const parts: string[] = [];
  for (const file of files) {
    if (off.includes(file.id)) continue;
    const skip = new Set(linesOff[String(file.id)] ?? []);
    const lines = file.text.split("\n").filter((line) => line.trim() && !skip.has(line));
    if (lines.length) parts.push(lines.join("\n"));
  }
  if (extra.trim()) parts.push(extra.trim());
  const full = parts.join("\n");
  if (full.length <= EXPERIENCES_MAX) return { text: full, total: full.length, truncated: false };
  const cut = full.slice(0, EXPERIENCES_MAX);
  const at = cut.lastIndexOf("\n");
  return { text: at > 0 ? cut.slice(0, at) : cut, total: full.length, truncated: true };
}

export const EMPTY_ESSAY: WritingEssay = { draft: "", limitOverride: "", plan: null, carryOver: null, review: null, reviewedDraft: null };

export function emptyDoc(): WritingDoc {
  return { version: 1, updatedAt: null, essays: {} };
}

/** 저장소 어댑터. 지금은 localWritingStorage 하나. 서버 저장으로 바꿀 때 같은 모양의 API 어댑터를 추가한다. */
export interface WritingStorage {
  load(studentId: string, scholarshipId: string): Promise<WritingDoc | null>;
  save(studentId: string, scholarshipId: string, doc: WritingDoc): Promise<void>;
  clear(studentId: string, scholarshipId: string): Promise<void>;
}

const writingKey = (studentId: string, scholarshipId: string) => `ssa.write.${studentId}.${scholarshipId}`;

/** 「공고 평가 기준과 비교」 결과를 이 브라우저에 둔다. key는 비교에 쓴 자료(경험 목록·마스터 자소서 선택)의 지문이고, 자료가 바뀌면 결과를 다시 쓰지 않는다. */
const fitKey = (studentId: string, scholarshipId: string) => `ssa.fit.${studentId}.${scholarshipId}`;

export function loadFit<T>(studentId: string, scholarshipId: string): { key: string; result: T } | null {
  try {
    const raw = window.localStorage.getItem(fitKey(studentId, scholarshipId));
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data.key === "string" && data.result ? data : null;
  } catch {
    return null;
  }
}

export function saveFit<T>(studentId: string, scholarshipId: string, value: { key: string; result: T } | null) {
  try {
    if (value) window.localStorage.setItem(fitKey(studentId, scholarshipId), JSON.stringify(value));
    else window.localStorage.removeItem(fitKey(studentId, scholarshipId));
  } catch {
    // 저장 공간이 꽉 찬 경우: 결과는 화면에서 계속 본다
  }
}

/** 자료 지문: 긴 글을 그대로 저장하지 않고 짧은 값으로 줄여 비교한다 */
export function fingerprint(parts: unknown): string {
  const text = JSON.stringify(parts);
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}:${h.toString(36)}`;
}

/** 소재 찾기 대화(문항 범위별)를 이 브라우저에 둔다. 페이지를 나갔다 와도 「새 대화」를 누르기 전까지 이어서 할 수 있다. */
const coachKey = (studentId: string, scholarshipId: string) => `ssa.coach.${studentId}.${scholarshipId}`;

export function loadCoachTurns(studentId: string, scholarshipId: string): Record<string, { role: "user" | "assistant"; content: string }[]> {
  try {
    const raw = window.localStorage.getItem(coachKey(studentId, scholarshipId));
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

export function saveCoachTurns(studentId: string, scholarshipId: string, turns: Record<string, { role: "user" | "assistant"; content: string }[]>) {
  try {
    const any = Object.values(turns).some((t) => t.length > 0);
    if (any) window.localStorage.setItem(coachKey(studentId, scholarshipId), JSON.stringify(turns));
    else window.localStorage.removeItem(coachKey(studentId, scholarshipId));
  } catch {
    // 저장 공간이 꽉 찬 경우: 대화는 화면에서 계속한다
  }
}

export const localWritingStorage: WritingStorage = {
  async load(studentId, scholarshipId) {
    try {
      const raw = window.localStorage.getItem(writingKey(studentId, scholarshipId));
      if (!raw) return null;
      const doc = JSON.parse(raw) as WritingDoc;
      return doc && doc.version === 1 && typeof doc.essays === "object" ? doc : null;
    } catch {
      return null;
    }
  },
  async save(studentId, scholarshipId, doc) {
    try {
      window.localStorage.setItem(writingKey(studentId, scholarshipId), JSON.stringify(doc));
    } catch {
      // 저장 공간이 꽉 찼거나 막힌 경우: 화면 작업은 계속한다
    }
  },
  async clear(studentId, scholarshipId) {
    window.localStorage.removeItem(writingKey(studentId, scholarshipId));
    window.localStorage.removeItem(coachKey(studentId, scholarshipId));
    window.localStorage.removeItem(fitKey(studentId, scholarshipId));
  },
};

/** 탭에 보여 줄 문항 상태 */
export type EssayStatus = "empty" | "writing" | "met" | "reviewed" | "over";

/** 문항 작성 상태.
 *  - 분량이 정해진 문항: 분량 안에 들어오면 충족(초록), 채우지 못했으면 작성 중(보라), 넘치면 분량 넘침(빨강)
 *  - 분량이 없는 문항: 충족을 판단할 기준이 없으니, 점검을 받고 그 뒤로 초안을 고치지 않았으면 점검 완료(초록), 아니면 작성 중 */
export function essayStatus(essay: WritingEssay | undefined, limitText: string | null | undefined): EssayStatus {
  const draft = essay?.draft ?? "";
  if (!draft.trim()) return "empty";
  const limit = parseLimit(limitText);
  const state = limit ? limitState(measure(draft, limit.unit), limit) : null;
  if (state === "over") return "over";
  if (state === "ok") return "met";
  if (state === "under") return "writing";
  return essay?.review && essay.reviewedDraft === draft ? "reviewed" : "writing";
}

export const STATUS_LABELS: Record<EssayStatus, string> = {
  empty: "아직 안 씀",
  writing: "작성 중",
  met: "분량 충족",
  reviewed: "점검 완료",
  over: "분량 넘침",
};

/** 점 색: 회색 아직 안 씀 · 보라 진행 중(작성 중) · 초록 충족(분량 충족·점검 완료) · 빨강 분량 넘침 */
export const STATUS_DOT: Record<EssayStatus, string> = {
  empty: "bg-slate-300",
  writing: "bg-brand",
  met: "bg-eligible",
  reviewed: "bg-eligible",
  over: "bg-ineligible",
};
