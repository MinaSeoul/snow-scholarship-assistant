import { X } from "lucide-react";
import type { ExtractedCondition } from "@/api/client";
import { CheckBadge, INPUT } from "@/components/admin/FormParts";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { boundLabel, CONDITION_TYPE_LABELS } from "@/lib/admin/preview";
import { FIELD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

export function ExtractedConditions({ items, onChange }: { items: ExtractedCondition[]; onChange: (items: ExtractedCondition[]) => void }) {
  const update = (index: number, patch: Partial<ExtractedCondition>) => onChange(items.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  return (
    <ol className="space-y-4">
      {items.map((c, i) => {
        const label = FIELD_LABELS[c.field] ?? "기타 조건";
        return (
          <li key={i} className="grid gap-x-4 gap-y-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 md:grid-cols-2">
            <div className="flex flex-col">
              <div className="mb-1.5 flex min-h-5 flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-slate-700">{label}</span>
                {boundLabel(c) && <span className="text-slate-500">{boundLabel(c)}</span>}
                <CheckBadge text={c.check === "not_found" && "확인 필요 (근거 미확인)"} />
              </div>
              <textarea
                className={cn(INPUT, "h-auto min-h-10 flex-1 resize-none py-2 leading-6 [field-sizing:content]")}
                maxLength={500}
                value={c.text}
                onChange={(e) => update(i, { text: c.op === "manual" ? e.target.value : e.target.value.replace(/\n/g, " ") })}
                aria-label={`${label} 기준값`}
              />
            </div>
            <EvidenceQuote variant="field" quote={c.evidence} file={c.file} page={c.page} />
            <div className="flex items-center gap-2 md:col-span-2">
              <select className={cn(INPUT, "w-24")} value={c.type} onChange={(e) => update(i, { type: e.target.value as ExtractedCondition["type"] })} aria-label={`${label} 종류`}>
                {Object.entries(CONDITION_TYPE_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
              <p className="min-w-0 flex-1 text-xs text-slate-500">{c.exception && `예외: ${c.exception}`}</p>
              <button type="button" onClick={() => onChange(items.filter((_, n) => n !== i))} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"><X className="h-3.5 w-3.5" />조건 빼기</button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
