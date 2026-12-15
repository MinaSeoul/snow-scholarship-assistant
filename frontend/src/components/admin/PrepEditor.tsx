import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, weightPercent } from "@/lib/utils";
import { Field, INPUT, TEXTAREA } from "./FormParts";

export interface PrepInfo {
  purpose: string;
  evaluation_points: string[];
  evaluation: { item: string; weight?: number | null }[];
  essays: { title?: string; prompt: string; summary?: string; limit?: string }[];
  writing_rules: string[];
  ai_policy: string;
}

export const EMPTY_PREP: PrepInfo = { purpose: "", evaluation_points: [], evaluation: [], essays: [], writing_rules: [], ai_policy: "" };

const LABEL = "mb-1.5 block text-xs font-bold text-slate-600";

function Lines({ label, value, onChange, placeholder }: { label: string; value: string[]; onChange: (value: string[]) => void; placeholder: string }) {
  return (
    <Field label={label} hint="한 줄에 하나씩">
      <textarea className={TEXTAREA} value={value.join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} placeholder={placeholder} />
    </Field>
  );
}

export function PrepEditor({ value, onChange }: { value: PrepInfo; onChange: (value: PrepInfo) => void }) {
  const set = <K extends keyof PrepInfo>(key: K, next: PrepInfo[K]) => onChange({ ...value, [key]: next });
  const setEssay = (index: number, patch: Partial<PrepInfo["essays"][number]>) => set("essays", value.essays.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  const setItem = (index: number, patch: Partial<PrepInfo["evaluation"][number]>) => set("evaluation", value.evaluation.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  return (
    <div className="space-y-6">
      <Field label="장학 취지">
        <textarea className={TEXTAREA} maxLength={1000} value={value.purpose} onChange={(e) => set("purpose", e.target.value)} placeholder="예: 지역 사회에 기여할 인재를 기릅니다" />
      </Field>

      <div>
        <span className={LABEL}>자기소개서 문항</span>
        <div className="space-y-4">
          {value.essays.map((essay, i) => (
            <div key={i} className="grid items-start gap-2 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 sm:grid-cols-[minmax(0,1fr)_2.5rem]">
              <div className="grid min-w-0 gap-2">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
                  <input className={INPUT} maxLength={200} value={essay.title ?? ""} onChange={(e) => setEssay(i, { title: e.target.value })} placeholder="문항 제목 (선택)" aria-label={`문항 ${i + 1} 제목`} />
                  <input className={INPUT} maxLength={100} value={essay.limit ?? ""} onChange={(e) => setEssay(i, { limit: e.target.value })} placeholder="분량 (예: 1,000자 이내)" aria-label={`문항 ${i + 1} 분량`} />
                </div>
                <textarea className={TEXTAREA} maxLength={2000} value={essay.prompt} onChange={(e) => setEssay(i, { prompt: e.target.value, summary: "" })} placeholder="문항 내용 (공고 원문 그대로)" aria-label={`문항 ${i + 1} 내용`} />
              </div>
              <Button type="button" variant="ghost" className="w-10 justify-self-end px-0" onClick={() => set("essays", value.essays.filter((_, n) => n !== i))} aria-label={`문항 ${i + 1} 지우기`}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          {value.essays.length < 20 && (
            <Button type="button" variant="outline" size="sm" className="w-full sm:w-40" onClick={() => set("essays", [...value.essays, { title: "", prompt: "", limit: "" }])}><Plus className="h-4 w-4" />문항 추가</Button>
          )}
        </div>
      </div>

      <div>
        <span className={LABEL}>평가 항목·배점(%)</span>
        <div className="space-y-2">
          {value.evaluation.map((item, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_6rem_2.5rem] items-start gap-2">
              <input className={INPUT} maxLength={200} value={item.item} onChange={(e) => setItem(i, { item: e.target.value })} placeholder="예: 서류 심사" aria-label={`평가 항목 ${i + 1}`} />
              <input className={INPUT} type="number" min={0} value={item.weight == null ? "" : weightPercent(item.weight)} onChange={(e) => setItem(i, { weight: e.target.value === "" ? null : Number(e.target.value) / 100 })} placeholder="배점(%)" aria-label={`평가 항목 ${i + 1} 배점`} />
              <Button type="button" variant="ghost" className="w-10 justify-self-end px-0" onClick={() => set("evaluation", value.evaluation.filter((_, n) => n !== i))} aria-label={`평가 항목 ${i + 1} 지우기`}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          {value.evaluation.length < 20 && (
            <Button type="button" variant="outline" size="sm" className="w-full sm:w-40" onClick={() => set("evaluation", [...value.evaluation, { item: "", weight: null }])}><Plus className="h-4 w-4" />평가 항목 추가</Button>
          )}
        </div>
      </div>

      <Lines label="평가 요소" value={value.evaluation_points} onChange={(next) => set("evaluation_points", next)} placeholder={"예: 리더십\n봉사 경험"} />
      <Lines label="작성 규칙" value={value.writing_rules} onChange={(next) => set("writing_rules", next)} placeholder={"예: A4 2쪽 이내\n글자 크기 11pt"} />

      <Field label="AI 활용 규정">
        <textarea className={TEXTAREA} maxLength={2000} value={value.ai_policy} onChange={(e) => set("ai_policy", e.target.value)} placeholder="공고에 AI 활용 규정이 있으면 그대로 적어 주세요" />
      </Field>
    </div>
  );
}
