import { ChevronLeft, ChevronRight, LayoutList } from "lucide-react";
import { STATUS_DOT, STATUS_LABELS, type EssayStatus } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";

export type TabKey = "all" | number;

type Item = { index: number; title: string; topic?: string | null; status: EssayStatus; length: number };

/** ‹ 전체 01 02 03 › 문항 번호 버튼. 번호 아래 점은 작성 상태, 마우스를 올리면 문항 제목과 상태가 보인다. */
export function EssayTabs({ items, active, onChange }: { items: Item[]; active: TabKey; onChange: (key: TabKey) => void }) {
  const order: TabKey[] = ["all", ...items.map((i) => i.index)];
  const at = order.indexOf(active);
  const go = (delta: number) => {
    const next = order[at + delta];
    if (next !== undefined) onChange(next);
  };
  const base = "relative grid h-11 min-w-11 place-items-center rounded-full border px-3 text-sm font-bold tabular-nums transition-colors";

  return (
    <nav aria-label="문항" className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => go(-1)} disabled={at <= 0} aria-label="이전 문항" className={cn(base, "border-line text-ink-sub hover:bg-purple-50 disabled:opacity-40")}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onChange("all")}
        aria-current={active === "all" ? "page" : undefined}
        title="지원서 전체: 소재 배분과 문항별 요약"
        className={cn(base, "gap-1", active === "all" ? "border-brand bg-brand text-white" : "border-line text-ink hover:bg-purple-50")}
      >
        <span className="flex items-center gap-1"><LayoutList className="h-4 w-4" />전체</span>
      </button>
      {items.map((item) => (
        <button
          key={item.index}
          type="button"
          onClick={() => onChange(item.index)}
          aria-current={active === item.index ? "page" : undefined}
          aria-label={`문항 ${item.index + 1} ${item.title}, ${STATUS_LABELS[item.status]}`}
          title={`${item.title} · ${STATUS_LABELS[item.status]}${item.length ? ` · ${item.length.toLocaleString()}자` : ""}`}
          className={cn(base, active === item.index ? "border-brand bg-brand text-white" : "border-line text-ink hover:bg-purple-50")}
        >
          <span className="flex items-center gap-2">
            <span className="tabular-nums">{String(item.index + 1).padStart(2, "0")}</span>
            <span className="max-w-[9rem] truncate font-semibold">{item.topic ?? item.title}</span>
            <span className={cn("h-2 w-2 shrink-0 rounded-full ring-2", active === item.index ? "ring-brand" : "ring-white", STATUS_DOT[item.status])} aria-hidden />
          </span>
        </button>
      ))}
      <button type="button" onClick={() => go(1)} disabled={at >= order.length - 1} aria-label="다음 문항" className={cn(base, "border-line text-ink-sub hover:bg-purple-50 disabled:opacity-40")}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </nav>
  );
}
