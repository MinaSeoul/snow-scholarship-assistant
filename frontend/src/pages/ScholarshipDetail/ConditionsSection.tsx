import { Count } from "@/components/common/SectionTitle";
import { Check, Minus, Star, X } from "lucide-react";
import { Link } from "react-router-dom";
import { attachmentUrl, type ConditionReason, type JudgeResult, type ScholarshipDetail } from "@/api/client";
import type { CheckValue } from "@/components/common/CheckButtons";
import { DetailCard, DetailItem, DetailSection, ITEM_TEXT, SourceLink, SourceQuote } from "@/components/common/DetailParts";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatBirthDate } from "@/lib/format";
import { PassButton } from "./PassButton";



const UNITS: Record<string, string> = {
  current_semester: "학기",
  current_year: "학년",
  completed_semesters: "학기",
  prev_semester_credits: "학점",
  current_semester_credits: "학점",
  income_bracket: "구간",
  volunteer_hours: "시간",
  program_length_years: "년",
};

const SCALES: Record<string, string> = {
  gpa_prev: " (4.5 만점)",
  gpa_total: " (4.5 만점)",
  gpa_prev_43: " (4.3 만점)",
  gpa_total_43: " (4.3 만점)",
};


function isPrerequisite(condition: ConditionReason): boolean {
  return condition.evidence?.source_id?.startsWith("prerequisite:") ?? false;
}

function titleOf(condition: ConditionReason): string {
  return condition.label.replace(/\s*\(대전제\)$/, "");
}

function echoesTitle(condition: ConditionReason): boolean {
  const evidence = condition.evidence;
  return Boolean(evidence && !evidence.file && !evidence.page && evidence.quote?.trim() === titleOf(condition).trim());
}

function valueText(field: string, value: unknown): string {
  if (value === null || value === undefined) return "정보 없음";
  if (field === "birth_date" && typeof value === "string") return formatBirthDate(value);
  if (typeof value === "boolean") return value ? "예" : "아니요";
  if (Array.isArray(value)) return value.length > 0 ? value.map((v) => valueText(field, v)).join(", ") : "해당 없음";
  if (typeof value === "number") return `${field.startsWith("gpa") && Number.isInteger(value) ? value.toFixed(1) : value}${UNITS[field] ?? ""}`;
  return String(value);
}

function birthRule(operator: string | null | undefined, required: unknown): string | null {
  if (operator === "gte" && typeof required === "string") return `${formatBirthDate(required)} 이후 출생`;
  if (operator === "lte" && typeof required === "string") return `${formatBirthDate(required)} 이전 출생`;
  if (operator === "between" && Array.isArray(required) && required.length === 2) {
    const [start, end] = required as (string | null)[];
    if (start && end) return `${formatBirthDate(start)}~${formatBirthDate(end)} 출생`;
    if (start) return `${formatBirthDate(start)} 이후 출생`;
    if (end) return `${formatBirthDate(end)} 이전 출생`;
  }
  return null;
}

function ruleText({ field, operator, required, type }: ConditionReason): string {
  const value = valueText(field, required);
  const birth = field === "birth_date" ? birthRule(operator, required) : null;
  const rule =
    birth ? birth
    : operator === "gte" ? `${value} 이상${SCALES[field] ?? ""}`
    : operator === "lte" ? `${value} 이하${SCALES[field] ?? ""}`
    : operator === "not_in" ? `${value} 아님`
    : operator === "bool" ? (required === false ? "아니요" : "예")
    : value;
  return type === "exclude" ? `제외 대상: ${rule}` : rule;
}

function josa(word: string, withFinal: string, withoutFinal: string): string {
  const last = [...word].reverse().find((ch) => ch >= "가" && ch <= "힣");
  if (!last) return withFinal;
  return (last.charCodeAt(0) - 0xac00) % 28 === 0 ? withoutFinal : withFinal;
}

export function conditionSentence(condition: ConditionReason, rule: string): string {
  const label = titleOf(condition);
  if (condition.operator === "bool") {
    const topic = label.replace(/\s*여부$/, "");
    return condition.required === false ? `${topic}${josa(topic, "이", "가")} 아님` : `${topic}에 해당`;
  }
  const many = condition.operator === "in" && Array.isArray(condition.required) && condition.required.length > 1;
  return `${label}${josa(label, "이", "가")} ${rule.replace(/^제외 대상: /, "")}${many ? " 중 하나" : ""}`;
}

interface MetRow {
  condition: ConditionReason;
  rule: string;
}

export function metRows(conditions: ConditionReason[]): MetRow[] {
  const rows: MetRow[] = [];
  const used = new Set<ConditionReason>();
  for (const condition of conditions) {
    if (used.has(condition)) continue;
    const { field, operator, required, type } = condition;
    const pair = type === "required" && typeof required === "number" && (operator === "gte" || operator === "lte")
      ? conditions.find((c) => c !== condition && !used.has(c) && c.type === "required" && c.field === field
        && typeof c.required === "number" && c.operator === (operator === "gte" ? "lte" : "gte"))
      : undefined;
    if (pair) {
      used.add(pair);
      const [low, high] = operator === "gte" ? [condition, pair] : [pair, condition];
      rows.push({ condition, rule: low.required === high.required ? valueText(field, low.required) : `${low.required}~${valueText(field, high.required)}` });
    } else {
      rows.push({ condition, rule: ruleText(condition) });
    }
  }
  return rows;
}

function ConditionSource({ condition, scholarship }: { condition: ConditionReason; scholarship: ScholarshipDetail }) {
  const evidence = condition.evidence;
  if (!evidence) return null;
  if (isPrerequisite(condition)) return <span className="text-slate-500">규정 근거</span>;
  return <SourceLink file={evidence.file} page={evidence.page} href={attachmentUrl(scholarship, evidence.file, evidence.page)} />;
}

/** 학생이 원문을 보고 확인할 수 있는 조건: 직접 확인이거나 이미 확인한 조건 (정보 부족은 프로필·포털로 채운다) */
function checkable(condition: ConditionReason): boolean {
  return Boolean(condition.check_key) && !condition.waived && condition.type !== "preferred"
    && (condition.result === "manual" || condition.checked_by_student === true);
}

type Tone = "met" | "check" | "unmet" | "muted";

const TONES: Record<Tone, { icon: string; label: string; Icon: typeof Check | null }> = {
  met: { icon: "text-eligible", label: "충족", Icon: Check },
  check: { icon: "text-check", label: "확인 전", Icon: null },
  unmet: { icon: "text-ineligible", label: "미충족", Icon: X },
  muted: { icon: "text-slate-500", label: "참고", Icon: Minus },
};

function toneOf(condition: ConditionReason): Tone {
  if (condition.waived || condition.type === "preferred") return "muted";
  if (condition.result === "met") return "met";
  return condition.result === "unmet" ? "unmet" : "check";
}

function kindText(condition: ConditionReason): string | null {
  if (condition.waived) return "다른 조건으로 충족";
  if (condition.type === "preferred") return "우대 조건";
  return condition.type === "exclude" ? "제외 조건" : null;
}

const CHECK_LABELS = {
  required: { met: "충족해요", unmet: "충족하지 않아요" },
  exclude: { met: "해당하지 않아요", unmet: "해당해요" },
} as const;

function ConditionRow({ condition, rule, scholarship, busy, onCheck }: {
  condition: ConditionReason;
  rule?: string;
  scholarship: ScholarshipDetail;
  busy?: boolean;
  onCheck?: (value: CheckValue | null) => void;
}) {
  const tone = toneOf(condition);
  const excluded = checkable(condition) && condition.type === "exclude";
  const style = TONES[tone];
  const checked = condition.checked_by_student === true;
  const manual = (condition.operator === "manual" && condition.actual == null) || checked;
  const plainMet = tone === "met" && !checked;
  const Icon = condition.type === "preferred" ? Star : style.Icon;
  return (
    <DetailItem
      icon={Icon ? <Icon className="h-5 w-5" strokeWidth={2.75} /> : "?"}
      iconClassName={style.icon}
      title={<>{plainMet ? conditionSentence(condition, rule ?? ruleText(condition)) : titleOf(condition)}{excluded && " (제외 조건)"}<span className="sr-only"> ({style.label})</span></>}
      aside={plainMet
        ? <span className="font-bold text-eligible">내 정보: {valueText(condition.field, condition.actual)}</span>
        : excluded ? null : kindText(condition)}
    >
      {!plainMet && !manual && condition.message && <p className={ITEM_TEXT}>{condition.message}</p>}
      {!plainMet && !manual && condition.operator !== "manual" && condition.result === "missing" && (
        <p className={ITEM_TEXT}>
          {isPrerequisite(condition) ? "규정" : "공고"} 기준: {ruleText(condition)} · <Link to="/profile" className="font-bold text-primary hover:underline">내 정보 입력하기</Link>
        </p>
      )}
      {!echoesTitle(condition) && (
        <SourceQuote
          source={condition.evidence && <ConditionSource condition={condition} scholarship={scholarship} />}
          quote={condition.evidence?.quote}
        />
      )}
      {onCheck && (
        <div className="flex flex-wrap gap-2">
          {(["met", "unmet"] as const).map((value) => (
            <PassButton
              key={value}
              tone={value}
              label={CHECK_LABELS[condition.type === "exclude" ? "exclude" : "required"][value]}
              passed={checked && condition.result === value}
              busy={busy}
              onChange={(passed) => onCheck(passed ? value : null)}
            />
          ))}
        </div>
      )}
    </DetailItem>
  );
}

export function ConditionsSection({ judge, scholarship, busyKey, onCheck }: {
  judge: JudgeResult;
  scholarship: ScholarshipDetail;
  /** 저장 중인 조건 키 */
  busyKey?: string | null;
  /** 직접 확인 조건을 확인·되돌리기 (없으면 버튼을 그리지 않음) */
  onCheck?: (key: string, value: CheckValue | null) => void;
}) {
  const reasons = judge.reasons ?? [];
  const main = reasons.filter((r) => !r.waived && r.type !== "preferred");
  const extra = reasons.filter((r) => r.waived || r.type === "preferred");
  const isChecklist = (r: ConditionReason) => r.result === "manual" || r.checked_by_student === true;
  const attention = [
    ...main.filter((r) => r.result === "unmet" && !isChecklist(r)),
    ...main.filter((r) => r.result === "missing"),
    ...main.filter(isChecklist),
  ];
  const rows = metRows(main.filter((r) => r.result === "met" && !r.checked_by_student));
  const met = main.filter((r) => r.result === "met").length;
  const rowProps = (condition: ConditionReason) => {
    const key = condition.check_key;
    return {
      condition,
      scholarship,
      busy: busyKey != null && busyKey === key,
      onCheck: onCheck && key && checkable(condition) ? (value: CheckValue | null) => onCheck(key, value) : undefined,
    };
  };

  return (
    <DetailSection
      title={<span className="flex items-center gap-2.5">자격 조건 <StatusBadge status={judge.status} /></span>}
      note={main.length > 0 && <span className="text-sm">{main.length}개 중 <Count>{met}개</Count> 충족</span>}
    >
      {reasons.length === 0 ? (
        <DetailCard className="p-4 text-sm text-slate-600 sm:px-5">등록된 자격 조건이 없어요. 공고 원문을 확인해 주세요.</DetailCard>
      ) : (
        <DetailCard>
          <ul className="divide-y divide-slate-100">
            {attention.map((condition, index) => <ConditionRow key={`a-${condition.field}-${index}`} {...rowProps(condition)} />)}
            {rows.map(({ condition, rule }, index) => <ConditionRow key={`m-${condition.field}-${index}`} condition={condition} rule={rule} scholarship={scholarship} />)}
            {extra.map((condition, index) => <ConditionRow key={`e-${condition.field}-${index}`} condition={condition} scholarship={scholarship} />)}
          </ul>
        </DetailCard>
      )}
    </DetailSection>
  );
}
