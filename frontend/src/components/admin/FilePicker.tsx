import { Upload } from "lucide-react";
import { useState } from "react";
import { FILE_ACCEPT, FILE_HINT, fileProblem, MAX_BYTES } from "@/lib/admin/files";
import { cn } from "@/lib/utils";

export function FilePicker({ onPick, disabled, accept = FILE_ACCEPT, hint = FILE_HINT, maxBytes = MAX_BYTES }: { onPick: (files: File[]) => void; disabled?: boolean; accept?: string; hint?: string; maxBytes?: number }) {
  const [over, setOver] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  function take(list: FileList | null) {
    const files = [...(list ?? [])];
    setProblems(files.flatMap((f) => fileProblem(f, accept, maxBytes) ?? []));
    const ok = files.filter((f) => !fileProblem(f, accept, maxBytes));
    if (ok.length > 0) onPick(ok);
  }

  return (
    <div>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) take(e.dataTransfer.files);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-5 text-center text-sm font-semibold text-slate-600 focus-within:ring-2 focus-within:ring-brand-soft transition-colors hover:bg-purple-50",
          over ? "border-brand bg-brand-soft" : "border-purple-200",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        <Upload className="h-5 w-5 text-brand" />
        파일을 끌어다 놓거나 눌러서 고르세요
        <span className="text-xs font-normal text-slate-500">{hint}</span>
        <input
          type="file"
          multiple
          accept={accept}
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            take(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {problems.map((p) => <p key={p} role="alert" className="mt-1 text-xs font-semibold text-ineligible">{p}</p>)}
    </div>
  );
}
