import { Plus, Trash2 } from "lucide-react";
import type { PostAward } from "@/api/client";
import { Button } from "@/components/ui/button";
import { POST_AWARD_LABELS, type PostAwardKind } from "@/lib/postAward";
import { cn } from "@/lib/utils";
import { INPUT } from "./FormParts";

const KINDS = Object.keys(POST_AWARD_LABELS) as PostAwardKind[];
const PLACEHOLDERS: Record<PostAwardKind, string> = {
  duplicate: "예: 다른 재단 장학금은 함께 받을 수 없어요",
  grade: "예: 직전 학기 평균 3.0 이상을 유지해야 해요",
  leave: "예: 선발 후 1년 안에는 휴학할 수 없어요",
  report: "예: 매 학기 성적표를 내야 해요",
  activity: "예: 장학증서 수여식에 참석해야 해요",
};
const GROWING = cn(INPUT, "h-auto min-h-10 resize-none py-2 leading-[1.375rem] [field-sizing:content]");

export function PostAwardEditor({ items, onChange }: { items: PostAward[]; onChange: (items: PostAward[]) => void }) {
  const update = (index: number, patch: Partial<PostAward>) => onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <div className="space-y-4">
      {items.map((item, i) => (
        <div key={i} className="grid items-start gap-2 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 sm:grid-cols-[10rem_minmax(0,1fr)_2.5rem]">
          <select className={INPUT} value={item.kind} onChange={(e) => update(i, { kind: e.target.value as PostAwardKind })} aria-label={`지킬 것 ${i + 1} 종류`}>
            {KINDS.map((kind) => <option key={kind} value={kind}>{POST_AWARD_LABELS[kind]}</option>)}
          </select>
          <div className="grid min-w-0 gap-2">
            <textarea className={GROWING} rows={1} value={item.title} maxLength={100} onChange={(e) => update(i, { title: e.target.value.replace(/\n/g, " ") })} placeholder={PLACEHOLDERS[item.kind]} aria-label={`지킬 것 ${i + 1}`} />
            <textarea className={GROWING} rows={1} value={item.detail ?? ""} maxLength={300} onChange={(e) => update(i, { detail: e.target.value })} placeholder="덧붙일 설명 (선택)" aria-label={`지킬 것 ${i + 1} 설명`} />
            {item.evidence && <p className="px-3 text-xs leading-5 text-slate-500">원문 “{item.evidence}”</p>}
          </div>
          <Button type="button" variant="ghost" className="w-10 justify-self-end px-0" onClick={() => onChange(items.filter((_, n) => n !== i))} aria-label={`지킬 것 ${i + 1} 지우기`}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {items.length < 20 && (
        <Button type="button" variant="outline" size="sm" className="w-full sm:w-40" onClick={() => onChange([...items, { kind: "activity", title: "" }])}><Plus className="h-4 w-4" />지킬 것 추가</Button>
      )}
    </div>
  );
}
