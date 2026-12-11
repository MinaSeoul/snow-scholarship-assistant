import { Link } from "react-router-dom";
import { attachmentUrl, type ConditionReason, type JudgeResult, type ScholarshipDetail } from "@/api/client";
import { CollapsibleCard, DetailCard, DetailRow, DetailSection, Quote, SourceLink } from "@/components/common/DetailParts";
import { cn } from "@/lib/utils";

type Result = ConditionReason["result"];

const RESULT_LABELS: Record<Result, { label: string; className: string }> = {
  unmet: { label: "미충족", className: "text-ineligible" },
  missing: { label: "정보 필요", className: "text-check" },
  manual: { label: "직접 확인", className: "text-primary" },
  met: { label: "충족", className: "" },
};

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

const TABLE_GRID = "sm:grid sm:grid-cols-[7rem_minmax(0,1.6fr)_minmax(0,1fr)_6.5rem] sm:gap-x-4";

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

function AttentionRow({ condition, scholarship, checked, onToggle }: {
  condition: ConditionReason;
  scholarship: ScholarshipDetail;
  checked?: boolean;
  onToggle?: (checked: boolean) => void;
}) {
  const preferred = condition.type === "preferred";
  const { label, className } = condition.waived
    ? { label: "판정 제외", className: "" }
    : preferred
      ? { label: "우대", className: "" }
      : checked
        ? { label: "확인 완료", className: "text-primary" }
        : RESULT_LABELS[condition.result];
  const manual = condition.operator === "manual" && condition.actual == null;
  return (
    <DetailRow label={label} labelClassName={cn(className && "font-bold", className)} side={<ConditionSource condition={condition} scholarship={scholarship} />}>
      <h3 className="text-wrap-ko font-bold leading-6 text-slate-900">
        {titleOf(condition)}
        {condition.type === "exclude" && <span className="ml-2 text-xs font-semibold text-slate-500">제외 조건</span>}
      </h3>
      {!manual && <p className="text-wrap-ko text-sm leading-6 text-slate-700">{condition.message}</p>}
      {!manual && condition.operator !== "manual" && condition.result === "missing" && (
        <p className="text-sm leading-6 text-slate-700">
          {isPrerequisite(condition) ? "규정" : "공고"} 기준: {ruleText(condition)} · <Link to="/profile" className="font-bold text-primary hover:underline">내 정보 입력하기</Link>
        </p>
      )}
      <Quote text={condition.evidence?.quote} />
      {onToggle && (
        <label className="mt-2.5 flex w-fit cursor-pointer items-center gap-2 text-sm font-bold text-slate-800">
          <input type="checkbox" checked={checked} onChange={(event) => onToggle(event.target.checked)} className="h-4 w-4 accent-brand" />
          {condition.type === "exclude" ? "확인했어요, 이 조건에 해당하지 않아요" : "확인했어요, 이 조건을 충족해요"}
        </label>
      )}
    </DetailRow>
  );
}

function MetCard({ rows, scholarship }: { rows: MetRow[]; scholarship: ScholarshipDetail }) {
  return (
    <CollapsibleCard label="충족" title={`충족한 조건 ${rows.length}개`}>
      <div aria-hidden className={cn("hidden bg-purple-50 px-5 py-2 text-xs font-bold text-slate-700", TABLE_GRID)}>
        <span>항목</span><span>공고 기준</span><span>내 정보</span><span className="text-right">원문</span>
      </div>
      <ul className="divide-y divide-slate-100">
        {rows.map(({ condition, rule }, index) => (
          <li key={`${condition.field}-${index}`} className={cn("space-y-1 px-4 py-3 text-sm leading-6 sm:space-y-0 sm:px-5", TABLE_GRID)}>
            <p className="text-wrap-ko font-bold text-slate-900">{titleOf(condition)}</p>
            <div className="min-w-0">
              <p className="text-wrap-ko font-semibold text-slate-900"><span className="mr-2 text-xs font-medium text-slate-500 sm:hidden">{isPrerequisite(condition) ? "규정 기준" : "공고 기준"}</span>{rule}</p>
              <Quote text={condition.evidence?.quote} />
            </div>
            <p className="text-wrap-ko font-semibold text-slate-900"><span className="mr-2 text-xs font-medium text-slate-500 sm:hidden">내 정보</span>{valueText(condition.field, condition.actual)}</p>
            <div className="text-xs leading-6 sm:text-right"><ConditionSource condition={condition} scholarship={scholarship} /></div>
          </li>
        ))}
      </ul>
    </CollapsibleCard>
  );
}

export function ConditionsSection({ judge, scholarship, keyOf, checked, onToggle }: {
  judge: JudgeResult;
  scholarship: ScholarshipDetail;
  keyOf?: Map<ConditionReason, string>;
  checked: ReadonlySet<string>;
  onToggle: (key: string, value: boolean) => void;
}) {
  const reasons = judge.reasons ?? [];
  const main = reasons.filter((r) => !r.waived && r.type !== "preferred");
  const extra = reasons.filter((r) => r.waived || r.type === "preferred");
  const attention = RESULT_ORDER.flatMap((result) => main.filter((r) => r.result === result));
  const rows = metRows(main.filter((r) => r.result === "met"));
  const confirmed = attention.filter((r) => {
    const key = keyOf?.get(r);
    return key !== undefined && checked.has(key);
  }).length;

  return (
    <DetailSection
      title="자격 조건"
      note={main.length > 0 && `${rows.length + confirmed} / ${rows.length + attention.length} 충족`}
    >
      <div className="space-y-3">
        {attention.length > 0 && (
          <DetailCard className="border-purple-300">
            <ul className="divide-y divide-slate-100">
              {attention.map((condition, index) => {
                const key = keyOf?.get(condition);
                return (
                  <AttentionRow
                    key={`${condition.field}-${index}`}
                    condition={condition}
                    scholarship={scholarship}
                    checked={key !== undefined && checked.has(key)}
                    onToggle={key !== undefined ? (value) => onToggle(key, value) : undefined}
                  />
                );
              })}
            </ul>
          </DetailCard>
        )}
        {rows.length > 0 && <MetCard rows={rows} scholarship={scholarship} />}
        {extra.length > 0 && (
          <DetailCard>
            <ul className="divide-y divide-slate-100">
              {extra.map((condition, index) => <AttentionRow key={`${condition.field}-${index}`} condition={condition} scholarship={scholarship} />)}
            </ul>
          </DetailCard>
        )}
        {reasons.length === 0 && <DetailCard className="p-4 text-sm text-slate-600 sm:px-5">등록된 자격 조건이 없어요. 공고 원문을 확인해 주세요.</DetailCard>}
      </div>
    </DetailSection>
  );
}
