import { FileText, Trash2 } from "lucide-react";
import { useState } from "react";
import { adminApi, type AdminDetailResponse, type Attachment } from "@/api/client";
import { FilePicker } from "@/components/admin/FilePicker";
import { formatSize } from "@/lib/admin/files";
import { errorMessage } from "@/lib/admin/store";

export function AttachmentsEditor({ scholarshipId, attachments, onChanged }: {
  scholarshipId: string;
  attachments: Attachment[];
  onChanged: (detail: AdminDetailResponse) => void;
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
            <li key={a.name} className="flex items-center gap-3 px-3 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                {a.available ? (
                  <button type="button" disabled={busy} onClick={() => void run(() => adminApi.openFile(scholarshipId, a))} className="block max-w-full truncate text-left font-semibold text-primary hover:underline">{a.label}</button>
                ) : (
                  <p className="font-semibold text-slate-500">{a.label}</p>
                )}
                <p className="truncate text-xs text-slate-500">
                  {a.available ? [a.label === a.name ? null : a.name, formatSize(a.size)].filter(Boolean).join(" · ") : `서버에 파일이 없어요. 「${a.name}」 이름으로 올리면 열려요.`}
                </p>
              </div>
              {a.file_id != null && (
                <button type="button" disabled={busy} aria-label={`${a.name} 지우기`} onClick={() => void run(() => adminApi.removeFile(scholarshipId, a.file_id!))} className="rounded p-1.5 text-slate-400 hover:bg-purple-100 hover:text-ineligible">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <FilePicker disabled={busy} onPick={(files) => void run(() => adminApi.uploadFiles(scholarshipId, files))} />
      {error && <p role="alert" className="text-xs font-semibold text-ineligible">{error}</p>}
    </div>
  );
}
