import { FileText, Trash2 } from "lucide-react";
import { formatSize } from "@/lib/admin/files";

export function FileList({ files, disabled, onChange }: { files: File[]; disabled?: boolean; onChange: (files: File[]) => void }) {
  if (files.length === 0) return null;
  return (
    <ul className="mt-3 divide-y rounded-lg border">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="flex items-center gap-3 py-2 pl-3 pr-2 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-slate-800">{f.name}</span>
            <span className="block truncate text-xs text-slate-500">{formatSize(f.size)}</span>
          </span>
          <button type="button" disabled={disabled} aria-label={`${f.name} 빼기`} title="빼기" onClick={() => onChange(files.filter((_, n) => n !== i))} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-purple-50 hover:text-ineligible"><Trash2 className="h-4 w-4" /></button>
        </li>
      ))}
    </ul>
  );
}
