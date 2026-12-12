import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { INPUT } from "./FormParts";

export interface FormEntry {
  name: string;
  required: boolean;
  file?: string | null;
  download_url?: string | null;
}

export function formFromFile(file: string): FormEntry {
  return { name: file.replace(/\.[^.]+$/, ""), required: true, file };
}

export function FormsEditor({ items, files, onChange }: { items: FormEntry[]; files: string[]; onChange: (items: FormEntry[]) => void }) {
  const update = (index: number, patch: Partial<FormEntry>) => onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <div className="space-y-4">
      {items.map((item, i) => (
        <div key={i} className="grid items-start gap-2 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 sm:grid-cols-[minmax(0,1fr)_6rem_2.5rem]">
          <div className="grid min-w-0 gap-2">
            <input className={INPUT} value={item.name} maxLength={200} onChange={(e) => update(i, { name: e.target.value })} placeholder="예: 장학금 신청서" aria-label={`양식 ${i + 1} 이름`} />
            <select className={INPUT} value={item.file ?? ""} onChange={(e) => update(i, { file: e.target.value || null })} aria-label={`양식 ${i + 1} 파일`}>
              <option value="">파일 없음</option>
              {item.file && !files.includes(item.file) && <option value={item.file}>{item.file} (없는 파일)</option>}
              {files.map((file) => <option key={file} value={file}>{file}</option>)}
            </select>
            <input className={INPUT} value={item.download_url ?? ""} onChange={(e) => update(i, { download_url: e.target.value || null })} placeholder="내려받는 링크 (선택)" aria-label={`양식 ${i + 1} 링크`} />
          </div>
          <select className={INPUT} value={item.required ? "yes" : "no"} onChange={(e) => update(i, { required: e.target.value === "yes" })} aria-label={`양식 ${i + 1} 필수 여부`}>
            <option value="yes">필수</option>
            <option value="no">선택</option>
          </select>
          <Button type="button" variant="ghost" className="w-10 justify-self-end px-0" onClick={() => onChange(items.filter((_, n) => n !== i))} aria-label={`양식 ${i + 1} 지우기`}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {items.length < 20 && (
        <Button type="button" variant="outline" size="sm" className="w-full sm:w-40" onClick={() => onChange([...items, { name: "", required: true }])}><Plus className="h-4 w-4" />양식 추가</Button>
      )}
    </div>
  );
}
