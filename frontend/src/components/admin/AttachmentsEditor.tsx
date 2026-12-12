import { Check, FileText, Pencil, RefreshCw, Trash2 } from "lucide-react";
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
  const [editing, setEditing] = useState<string | null>(null);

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
    <div>
      <FilePicker disabled={busy} onPick={(files) => void run(() => adminApi.uploadFiles(scholarshipId, files))} />
      {attachments.length > 0 && (
        <ul className="mt-3 divide-y rounded-lg border">
          {attachments.map((a) => {
            const shown = labels?.[a.name]?.trim() || a.label;
            const editingThis = editing === a.name;
            return (
              <li key={a.name} className="flex items-center gap-1 pr-2 text-sm">
                {editingThis && onLabel ? (
                  <div className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2">
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <input
                      autoFocus
                      className={INPUT}
                      maxLength={100}
                      value={labels?.[a.name] ?? ""}
                      placeholder={a.label}
                      onChange={(e) => onLabel(a.name, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Escape") setEditing(null);
                      }}
                      aria-label={`${a.name} 학생에게 보일 이름`}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy || !a.available}
                    onClick={() => void run(() => adminApi.openFile(scholarshipId, a))}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-left enabled:hover:bg-purple-50 disabled:cursor-default"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="min-w-0">
                      <span className={cn("block truncate font-semibold", a.available ? "text-slate-800" : "text-slate-500")}>{shown}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {a.available ? [a.name, formatSize(a.size)].filter(Boolean).join(" · ") : `${a.name} · 서버에 파일이 없어요`}
                      </span>
                    </span>
                  </button>
                )}
                {onLabel && (
                  <button type="button" disabled={busy} aria-label={editingThis ? "이름 바꾸기 끝내기" : `${a.name} 이름 바꾸기`} title={editingThis ? "완료" : "이름 바꾸기"} onClick={() => setEditing(editingThis ? null : a.name)} className={ICON_BUTTON}>
                    {editingThis ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                  </button>
                )}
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
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-xs font-semibold text-ineligible">{error}</p>}
    </div>
  );
}
