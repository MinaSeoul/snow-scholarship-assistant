import { Plus, Trash2 } from "lucide-react";
import type { ExtraNote } from "@/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Field, INPUT } from "./FormParts";

const PLACEHOLDERS: Record<ExtraNote["kind"], string> = {
  "일정 변경": "예: 접수 기간이 12월 20일 17시까지 연장됐어요.",
  "제출처·연락처": "예: 제출 메일이 scholarship@sookmyung.ac.kr로 바뀌었어요.",
  "제출 서류": "예: 통장 사본을 추가로 제출해야 해요.",
  기타: "예: 서류는 원본만 인정해요.",
};
const KINDS = Object.keys(PLACEHOLDERS) as ExtraNote["kind"][];

export function ExtraNotesEditor({ notes, onChange }: { notes: ExtraNote[]; onChange: (notes: ExtraNote[]) => void }) {
  const update = (index: number, patch: Partial<ExtraNote>) => onChange(notes.map((n, i) => (i === index ? { ...n, ...patch } : n)));
  return (
    <div className="space-y-4">
      {notes.map((note, i) => (
        <div key={i} className="grid gap-4 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field label="종류">
            <select className={INPUT} value={note.kind} onChange={(e) => update(i, { kind: e.target.value as ExtraNote["kind"] })} aria-label={`확인 사항 ${i + 1} 종류`}>
              {KINDS.map((kind) => <option key={kind}>{kind}</option>)}
            </select>
          </Field>
          <Field label="학생에게 알릴 내용">
            <div className="flex items-start gap-2">
              <textarea
                className={cn(INPUT, "h-auto min-h-10 min-w-0 flex-1 resize-none py-2 leading-[1.375rem] [field-sizing:content]")}
                value={note.text}
                maxLength={500}
                onChange={(e) => update(i, { text: e.target.value })}
                placeholder={PLACEHOLDERS[note.kind]}
                aria-label={`확인 사항 ${i + 1} 내용`}
              />
              <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => onChange(notes.filter((_, n) => n !== i))} aria-label={`확인 사항 ${i + 1} 지우기`}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </Field>
        </div>
      ))}
      {notes.length < 20 && (
        <Button type="button" variant="outline" size="sm" className="w-full sm:w-40" onClick={() => onChange([...notes, { kind: "기타", text: "" }])}><Plus className="h-4 w-4" />학생에게 알릴 내용 추가</Button>
      )}
    </div>
  );
}
