import { FileText, X } from "lucide-react";
import { formatSize } from "@/lib/admin/files";

export function FileList({ files, disabled, onChange }: { files: File[]; disabled?: boolean; onChange: (files: File[]) => void }) {
  if (files.length === 0) return null;
  return (
    <ul className="mt-2 divide-y rounded-lg border">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="flex items-center gap-2 px-3 py-2 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
          <span className="text-xs text-slate-500">{formatSize(f.size)}</span>
          <button type="button" disabled={disabled} aria-label={`${f.name} 빼기`} onClick={() => onChange(files.filter((_, n) => n !== i))} className="rounded p-1 text-slate-400 hover:bg-purple-100"><X className="h-4 w-4" /></button>
        </li>
      ))}
    </ul>
  );
}
