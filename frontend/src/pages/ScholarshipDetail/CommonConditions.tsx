import { attachmentUrl, type ConditionReason, type ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailItem, DetailSection, SourceLink, SourceQuote } from "@/components/common/DetailParts";
import { Count } from "@/components/common/SectionTitle";
import { FIELD_LABELS } from "@/lib/constants";
import { conditionSentence, metRows } from "./ConditionsSection";

const OPERATORS: Record<string, string> = { ">=": "gte", "<=": "lte", "==": "eq" };

function reasonsOf(scholarship: ScholarshipDetail): ConditionReason[] {
  return (scholarship.conditions ?? []).map((c) => {
    const manual = c.field === "other" || c.op === "manual";
    const text = typeof c.value === "string" && c.value.trim() ? c.value : c.evidence;
    return {
      field: c.field,
      type: c.type,
      label: manual ? text : FIELD_LABELS[c.field] ?? c.field,
      operator: OPERATORS[c.op] ?? c.op,
      required: c.value,
      result: manual ? "manual" : "met",
      message: "",
      evidence: { quote: c.evidence, page: c.page, file: c.file },
    } as ConditionReason;
  });
}

export function CommonConditions({ scholarship }: { scholarship: ScholarshipDetail }) {
  const reasons = reasonsOf(scholarship);
  const main = reasons.filter((r) => r.type !== "preferred");
  const manual = main.filter((r) => r.result === "manual");
  const rows = [
    ...manual.map((condition) => ({ condition, rule: null as string | null })),
    ...metRows(main.filter((r) => r.result !== "manual")),
    ...metRows(reasons.filter((r) => r.type === "preferred" && r.result !== "manual")),
    ...reasons.filter((r) => r.type === "preferred" && r.result === "manual").map((condition) => ({ condition, rule: null as string | null })),
  ];

  return (
    <DetailSection title="자격 조건" note={main.length > 0 && <span className="text-sm"><Count>{main.length}개</Count></span>}>
      {rows.length === 0 ? (
        <DetailCard className="p-4 text-sm text-slate-600 sm:px-5">등록된 자격 조건이 없어요. 공고 원문을 확인해 주세요.</DetailCard>
      ) : (
        <DetailCard>
          <ul className="divide-y divide-slate-100">
            {rows.map(({ condition, rule }, index) => {
              const excluded = condition.result === "manual" && condition.type === "exclude";
              const { quote, file, page } = condition.evidence ?? {};
              return (
                <DetailItem
                  key={index}
                  icon={index + 1}
                  title={rule === null ? (excluded ? `${condition.label} (제외 조건)` : condition.label) : conditionSentence(condition, rule)}
                  aside={condition.type === "preferred" ? "우대 조건" : condition.type === "exclude" && rule !== null ? "제외 조건" : null}
                >
                  {(file || page || quote?.trim() !== condition.label.trim()) && (
                    <SourceQuote source={(file || page) && <SourceLink file={file} page={page} href={attachmentUrl(scholarship, file, page)} />} quote={quote} />
                  )}
                </DetailItem>
              );
            })}
          </ul>
        </DetailCard>
      )}
    </DetailSection>
  );
}
