import { changeLabel, formatFieldValue } from "@/lib/admin/format";
import type { ChangeItem } from "@/lib/admin/store";
import { cn } from "@/lib/utils";

export function ChangeTable({ changes, compact = false }: { changes: ChangeItem[]; compact?: boolean }) {
  return (
    <ul className={cn("space-y-2", compact ? "text-xs" : "text-sm")}>
      {changes.map((c) => (
        <li key={c.key} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
          <p className="text-xs font-bold text-slate-600">{changeLabel(c.label)}</p>
          <p className="text-wrap-ko mt-1 line-clamp-6 whitespace-pre-line text-ineligible line-through decoration-1">{formatFieldValue(c.before)}</p>
          <p className="text-wrap-ko line-clamp-6 whitespace-pre-line font-semibold text-eligible">{formatFieldValue(c.after)}</p>
        </li>
      ))}
    </ul>
  );
}
