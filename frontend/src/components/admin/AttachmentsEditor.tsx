import { ExternalLink, FileText, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { adminApi, type AdminDetailResponse, type Attachment } from "@/api/client";
import { FilePicker } from "@/components/admin/FilePicker";
import { INPUT } from "@/components/admin/FormParts";
import { formatSize } from "@/lib/admin/files";
import { errorMessage } from "@/lib/admin/store";
import { cn } from "@/lib/utils";

const ICON_BUTTON = "inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-purple-50 hover:text-primary";

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

export function AttachmentsEditor({ scholarshipId, attachments, onChanged, labels, onLabel }: {
  scholarshipId: string;
  attachments: Attachment[];
  onChanged: (detail: AdminDetailResponse) => void;
  labels?: Record<string, string>;
  onLabel?: (name: string, label: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<AdminDetailResponse | void>) {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      if (next) onChanged(next);
    } catch (e) {
      setError(errorMessage(e, "파일을 처리하지 못했어요."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {attachments.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {attachments.map((a) => (
            <li key={a.name} className="flex items-center gap-2 px-3 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                {onLabel ? (
                  <input
                    className={cn(INPUT, "h-8 font-semibold")}
                    maxLength={100}
                    value={labels?.[a.name] ?? ""}
                    placeholder={a.label}
                    onChange={(e) => onLabel(a.name, e.target.value)}
                    aria-label={`${a.name} 학생에게 보일 이름`}
                  />
                ) : (
                  <p className={cn("truncate font-semibold", a.available ? "text-slate-800" : "text-slate-500")}>{a.label}</p>
                )}
                <p className={cn("truncate text-xs text-slate-500", onLabel && "mt-1 px-3")}>
                  {a.available ? [a.name, formatSize(a.size)].filter(Boolean).join(" · ") : `${a.name} · 서버에 파일이 없어요. 바꾸기로 올리면 열려요.`}
                </p>
              </div>
              {a.available ? (
                <button type="button" disabled={busy} aria-label={`${a.name} 열기`} title="열기" onClick={() => void run(() => adminApi.openFile(scholarshipId, a))} className={ICON_BUTTON}>
                  <ExternalLink className="h-4 w-4" />
                </button>
              ) : <span className="w-8 shrink-0" />}
              <label title="다른 파일로 바꾸기" className={cn(ICON_BUTTON, busy && "pointer-events-none opacity-50")}>
                <RefreshCw className="h-4 w-4" />
                <span className="sr-only">{a.name} 다른 파일로 바꾸기</span>
                <input
                  type="file"
                  className="sr-only"
                  accept={extension(a.name)}
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void run(() => adminApi.replaceFile(scholarshipId, a.name, file));
                  }}
                />
              </label>
              {a.file_id != null ? (
                <button type="button" disabled={busy} aria-label={`${a.name} 지우기`} title="지우기" onClick={() => void run(() => adminApi.removeFile(scholarshipId, a.file_id!))} className={cn(ICON_BUTTON, "hover:text-ineligible")}>
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : <span className="w-8 shrink-0" />}
            </li>
          ))}
        </ul>
      )}
      <FilePicker disabled={busy} onPick={(files) => void run(() => adminApi.uploadFiles(scholarshipId, files))} />
      {error && <p role="alert" className="text-xs font-semibold text-ineligible">{error}</p>}
    </div>
  );
}
