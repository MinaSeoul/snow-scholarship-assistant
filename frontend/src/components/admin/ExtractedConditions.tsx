import { BookOpenText, Plus, Trash2 } from "lucide-react";
import type { ExtractedCondition } from "@/api/client";
import { ConditionInput } from "@/components/admin/ConditionInput";
import { CheckBadge } from "@/components/admin/FormParts";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { Button } from "@/components/ui/button";
import { CONDITION_TYPE_LABELS } from "@/lib/admin/preview";
import { conditionTopic, type ConditionEdit } from "@/lib/admin/store";
import { FIELD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

interface ExtractedConditionsProps {
  items: ExtractedCondition[];
  onChange: (items: ExtractedCondition[]) => void;
  manual: ConditionEdit[];
  onManualChange: (items: ConditionEdit[]) => void;
}

export function ExtractedConditions({ items, onChange, manual, onManualChange }: ExtractedConditionsProps) {
  const rows = [
    ...items.map((condition, index) => ({ condition, index, extracted: true as const })),
    ...manual.map((condition, index) => ({ condition, index, extracted: false as const })),
  ];
  const update = (row: typeof rows[number], patch: Partial<ConditionEdit>) => {
    if (row.extracted) onChange(items.map((condition, index) => index === row.index ? { ...condition, ...patch } : condition));
    else onManualChange(manual.map((condition, index) => index === row.index ? { ...condition, ...patch } : condition));
  };
  const remove = (row: typeof rows[number]) => {
    if (row.extracted) onChange(items.filter((_, index) => index !== row.index));
    else onManualChange(manual.filter((_, index) => index !== row.index));
  };

  return (
    <>
      <ol className="space-y-4">
        {rows.map((row, i) => {
          const c = row.extracted ? row.condition : null;
          const label = c ? conditionTopic(c)?.label ?? FIELD_LABELS[c.field] ?? "기타 조건" : "기타 조건";
          return (
            <li key={`${row.extracted ? "extracted" : "manual"}-${row.index}`} className="grid gap-x-3 gap-y-1.5 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem]">
              <div className="flex min-h-7 items-center gap-2 text-xs">
                <div role="radiogroup" aria-label={`조건 ${i + 1} 종류`} className="inline-flex shrink-0 gap-0.5 rounded-lg border border-line bg-white p-0.5">
                  {(Object.keys(CONDITION_TYPE_LABELS) as ConditionEdit["type"][]).map((type) => (
                    <button key={type} type="button" role="radio" aria-checked={row.condition.type === type} onClick={() => update(row, { type })} className={cn(
                      "h-6 rounded-md px-2.5 text-xs font-bold transition-colors",
                      row.condition.type === type
                        ? type === "exclude" ? "bg-ineligible-soft text-ineligible" : type === "preferred" ? "bg-slate-100 text-slate-700" : "bg-purple-100 text-primary"
                        : "text-slate-500 hover:bg-purple-50 hover:text-slate-800",
                    )}>{CONDITION_TYPE_LABELS[type]}</button>
                  ))}
                </div>
                <span className="min-w-0 flex-1 font-bold text-slate-700">{label}</span>
                <CheckBadge text={c?.check === "not_found" && "확인 필요 (근거 미확인)"} />
              </div>
              <div className="hidden min-h-7 items-center gap-1.5 text-xs font-bold text-purple-800 md:flex">{c ? <><BookOpenText className="h-4 w-4" />공고 원문 근거</> : <span className="font-normal text-slate-500">직접 추가한 조건이에요</span>}</div>
              <span className="hidden md:block" />
              <div className="flex min-w-0"><ConditionInput condition={c ?? { op: "manual" }} value={row.condition.text} onChange={(text) => update(row, { text })} label={label} maxLength={500} /></div>
              {c ? <EvidenceQuote variant="field" bare quote={c.evidence} file={c.file} page={c.page} /> : <span className="hidden md:block" />}
              <Button type="button" variant="ghost" className="w-10 justify-self-end px-0" onClick={() => remove(row)} aria-label={`조건 ${i + 1} 지우기`}><Trash2 className="h-4 w-4" /></Button>
              {c?.exception && <p className="text-xs text-slate-500 md:col-span-3">예외: {c.exception}</p>}
            </li>
          );
        })}
      </ol>
      {rows.length < 30 && <Button type="button" variant="outline" size="sm" className="mt-4 w-full sm:w-40" onClick={() => onManualChange([...manual, { type: "required", text: "" }])}><Plus className="h-4 w-4" />조건 추가</Button>}
    </>
  );
}
