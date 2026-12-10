import { changeLabel, formatFieldValue } from "@/lib/admin/format";
import type { ChangeItem } from "@/lib/admin/store";
import { changedParts } from "@/lib/admin/textDiff";
import { cn } from "@/lib/utils";

export function ChangeTable({ changes, compact = false }: { changes: ChangeItem[]; compact?: boolean }) {
  return (
    <ul className={cn("space-y-2", compact ? "text-xs" : "text-sm")}>
      {changes.map((c) => {
        const parts = changedParts(c.before, c.after);
        return (
          <li key={c.key} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
            <p className="text-xs font-bold text-slate-600">{changeLabel(c.label)}</p>
            {parts.length === 0 && <p className="mt-1 text-slate-500">띄어쓰기·줄바꿈만 바뀌었어요.</p>}
            {parts.map((part, i) => (
              <div key={i} className="text-wrap-ko mt-1 space-y-0.5">
                {(part.before.length > 0 || !c.before.trim()) && <p className="whitespace-pre-line text-ineligible line-through decoration-1">{formatFieldValue(part.before.join("\n"))}</p>}
                {(part.after.length > 0 || !c.after.trim()) && <p className="whitespace-pre-line font-semibold text-eligible">{formatFieldValue(part.after.join("\n"))}</p>}
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
