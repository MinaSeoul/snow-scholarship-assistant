import { LayoutList } from "lucide-react";
import { STATUS_DOT, STATUS_LABELS, type EssayStatus } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";

export type TabKey = "all" | number;

type Item = { index: number; title: string; topic?: string | null; status: EssayStatus; length: number };

/** 전체 · 01 02 03 문항 탭. 번호 아래 점은 작성 상태, 마우스를 올리면 문항 제목과 상태가 보인다. */
export function EssayTabs({ items, active, onChange }: { items: Item[]; active: TabKey; onChange: (key: TabKey) => void }) {
  // 내 맞춤 장학금의 「전체 · 지원 가능…」 탭과 같은 모양: 높이 h-14, 고른 탭은 굵은 보라 글씨 + 3px 밑줄 (FilterTabs)
  const tab = (on: boolean) =>
    cn(
      "inline-flex h-14 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border-b-[3px] px-5 pt-[3px] text-base transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300",
      on ? "border-primary font-bold text-primary" : "border-transparent font-medium text-slate-600 hover:text-ink",
    );

  return (
    <nav aria-label="문항" role="tablist" className="flex overflow-x-auto overflow-y-hidden border-b border-line sm:gap-1">
      <button type="button" role="tab" aria-selected={active === "all"} onClick={() => onChange("all")} title="지원서 전체: 소재 배분과 문항별 요약" className={tab(active === "all")}>
        <LayoutList className="h-4 w-4" />전체
      </button>
      {items.map((item) => (
        <button
          key={item.index}
          type="button"
          role="tab"
          aria-selected={active === item.index}
          onClick={() => onChange(item.index)}
          aria-label={`문항 ${item.index + 1} ${item.topic ?? item.title}, ${STATUS_LABELS[item.status]}`}
          title={`${item.topic ?? item.title} · ${STATUS_LABELS[item.status]}${item.length ? ` · ${item.length.toLocaleString()}자` : ""}`}
          className={tab(active === item.index)}
        >
          <span className="text-sm tabular-nums">{String(item.index + 1).padStart(2, "0")}</span>
          <span className="max-w-[9rem] truncate">{item.topic ?? item.title}</span>
          <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[item.status])} aria-hidden />
        </button>
      ))}
    </nav>
  );
}
