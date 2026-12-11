import { Count } from "@/components/common/SectionTitle";
import { Check, Minus, Star, X } from "lucide-react";
import { Link } from "react-router-dom";
import { attachmentUrl, type ConditionReason, type JudgeResult, type ScholarshipDetail } from "@/api/client";
import { CheckButtons, type CheckValue } from "@/components/common/CheckButtons";
import { DetailCard, DetailSection, SourceLink } from "@/components/common/DetailParts";
import { StatusBadge } from "@/components/common/StatusBadge";
import { cn } from "@/lib/utils";

type Result = ConditionReason["result"];


const RESULT_ORDER: Result[] = ["unmet", "missing", "manual"];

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

function valueText(field: string, value: unknown): string {
  if (value === null || value === undefined) return "정보 없음";
  if (typeof value === "boolean") return value ? "예" : "아니요";
  if (Array.isArray(value)) return value.length > 0 ? value.map((v) => valueText(field, v)).join(", ") : "해당 없음";
  if (typeof value === "number") return `${field.startsWith("gpa") && Number.isInteger(value) ? value.toFixed(1) : value}${UNITS[field] ?? ""}`;
  return String(value);
}

function ruleText({ field, operator, required, type }: ConditionReason): string {
  const value = valueText(field, required);
  const rule =
    operator === "gte" ? `${value} 이상${SCALES[field] ?? ""}`
    : operator === "lte" ? `${value} 이하${SCALES[field] ?? ""}`
    : operator === "not_in" ? `${value} 아님`
    : operator === "bool" ? (required === false ? "아니요" : "예")
    : value;
  return type === "exclude" ? `제외 대상: ${rule}` : rule;
}

interface MetRow {
  condition: ConditionReason;
  rule: string;
}

function metRows(conditions: ConditionReason[]): MetRow[] {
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

/** 원문 인용과 출처 링크를 한 줄에: “…” · 공고문 1쪽 ↗ */
function QuoteLine({ condition, scholarship }: { condition: ConditionReason; scholarship: ScholarshipDetail }) {
  const quote = condition.evidence?.quote;
  const source = condition.evidence ? <ConditionSource condition={condition} scholarship={scholarship} /> : null;
  if (!quote && !source) return null;
  return (
    <p className="text-wrap-ko mt-1 text-[13px] leading-6 text-slate-500">
      {/* 원문 위치를 앞에 둬서 줄마다 같은 자리에 보이게 */}
      {source}
      {quote && source && " · "}
      {quote && <>“{quote}”</>}
    </p>
  );
}

/** 학생이 원문을 보고 확인할 수 있는 조건: 직접 확인이거나 이미 확인한 조건 (정보 부족은 프로필·포털로 채운다) */
function checkable(condition: ConditionReason): boolean {
  return Boolean(condition.check_key) && !condition.waived && condition.type !== "preferred"
    && (condition.result === "manual" || condition.checked_by_student === true);
}

type Tone = "met" | "check" | "unmet" | "muted";

const TONES: Record<Tone, { row: string; icon: string; kicker: string; Icon: typeof Check | null }> = {
  met: { row: "", icon: "bg-eligible-soft text-eligible", kicker: "text-eligible", Icon: Check },
  // 시안 ①: 배경은 하얗게, 확인할 줄만 왼쪽 막대로 표시. 목록의 divide-y가 테두리 색을 덮어써서 막대는 안쪽 그림자로 그린다
  check: { row: "shadow-[inset_4px_0_0_theme(colors.check.solid)]", icon: "border-[1.5px] border-check-solid bg-check-soft text-check", kicker: "text-check", Icon: null },
  unmet: { row: "shadow-[inset_4px_0_0_theme(colors.ineligible.solid)]", icon: "border-[1.5px] border-ineligible-solid bg-ineligible-soft text-ineligible", kicker: "text-ineligible", Icon: X },
  muted: { row: "", icon: "bg-slate-100 text-slate-500", kicker: "text-slate-500", Icon: Minus },
};

function toneOf(condition: ConditionReason): { tone: Tone; kicker: string | null } {
  if (condition.waived) return { tone: "muted", kicker: "판정 제외 · 다른 조건으로 충족" };
  if (condition.type === "preferred") return { tone: "muted", kicker: "우대 조건" };
  const exclude = condition.type === "exclude" ? " · 제외 조건" : "";
  if (condition.checked_by_student) {
    return condition.result === "met"
      ? { tone: "met", kicker: `직접 확인함 · 충족${exclude}` }
      : { tone: "unmet", kicker: `직접 확인함 · 충족하지 않음${exclude}` };
  }
  if (condition.result === "manual") return { tone: "check", kicker: `직접 확인 · 확인 전${exclude}` };
  if (condition.result === "missing") return { tone: "check", kicker: `정보 필요${exclude}` };
  if (condition.result === "unmet") return { tone: "unmet", kicker: `미충족${exclude}` };
  return { tone: "met", kicker: null };
}

function ConditionRow({ condition, rule, scholarship, busy, onCheck }: {
  condition: ConditionReason;
  /** 충족 조건 한 줄 요약에 쓰는 공고 기준 (범위 조건은 합쳐서) */
  rule?: string;
  scholarship: ScholarshipDetail;
  busy?: boolean;
  onCheck?: (value: CheckValue | null) => void;
}) {
  const { tone, kicker } = toneOf(condition);
  const style = TONES[tone];
  const checked = condition.checked_by_student === true;
  const manual = (condition.operator === "manual" && condition.actual == null) || checked;
  const plainMet = kicker === null;
  const Icon = condition.type === "preferred" ? Star : style.Icon;
  return (
    <li className={cn("flex gap-3.5 px-4 py-4 sm:px-5", style.row, tone === "check" && "py-5")}>
      <span aria-hidden className={cn("mt-0.5 grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[15px] font-extrabold", style.icon)}>
        {Icon ? <Icon className="h-4 w-4" strokeWidth={3} /> : "?"}
      </span>
      <div className="min-w-0 flex-1">
        {plainMet ? (
          <p className="text-wrap-ko text-[15px] leading-7 text-slate-900">
            <b>{titleOf(condition)}</b>
            <span className="text-slate-700"> · {rule ?? ruleText(condition)}</span>
            <span className="font-bold text-eligible"> → 내 정보: {valueText(condition.field, condition.actual)}</span>
          </p>
        ) : (
          <>
            <p className={cn("text-[13px] font-bold leading-5", style.kicker)}>{kicker}</p>
            <h3 className="text-wrap-ko mt-0.5 max-w-[40rem] text-base leading-7 text-slate-900">{titleOf(condition)}</h3>
            {!manual && condition.message && <p className="text-wrap-ko text-sm leading-6 text-slate-700">{condition.message}</p>}
            {!manual && condition.operator !== "manual" && condition.result === "missing" && (
              <p className="text-sm leading-6 text-slate-700">
                {isPrerequisite(condition) ? "규정" : "공고"} 기준: {ruleText(condition)} · <Link to="/profile" className="font-bold text-primary hover:underline">내 정보 입력하기</Link>
              </p>
            )}
          </>
        )}
        <QuoteLine condition={condition} scholarship={scholarship} />
        {onCheck && (
          <CheckButtons
            kind={condition.type}
            value={checked ? (condition.result as CheckValue) : null}
            busy={busy}
            onChoose={onCheck}
            className="mt-3"
          />
        )}
      </div>
    </li>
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
  // 확인할 조건 → 학생이 확인한 조건(되돌릴 수 있게) → 충족한 조건 → 우대·판정 제외
  const attention = [
    ...RESULT_ORDER.flatMap((result) => main.filter((r) => r.result === result && !r.checked_by_student)),
    ...main.filter((r) => r.checked_by_student),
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
