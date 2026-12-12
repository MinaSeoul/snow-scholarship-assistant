import { LayoutList } from "lucide-react";
import { STATUS_DOT, STATUS_LABELS, type EssayStatus } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";

export type TabKey = "all" | number;

type Item = { index: number; title: string; topic?: string | null; status: EssayStatus; length: number };

/** 전체 · 01 02 03 문항 탭. 번호 아래 점은 작성 상태, 마우스를 올리면 문항 제목과 상태가 보인다. */
export function EssayTabs({ items, active, onChange }: { items: Item[]; active: TabKey; onChange: (key: TabKey) => void }) {
  // 헤더 메뉴와 같은 밑줄 탭: 고른 탭 아래에 보라색 줄이 바로 붙는다
  const tab = (on: boolean) =>
    cn("-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors", on ? "border-brand font-bold text-brand" : "border-transparent font-semibold text-ink-sub hover:text-ink");

  return (
    <nav aria-label="문항" className="flex items-end gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
      <button type="button" onClick={() => onChange("all")} aria-current={active === "all" ? "page" : undefined} title="지원서 전체: 소재 배분과 문항별 요약" className={tab(active === "all")}>
        <LayoutList className="h-4 w-4" />전체
      </button>
      {items.map((item) => (
        <button
          key={item.index}
          type="button"
          onClick={() => onChange(item.index)}
          aria-current={active === item.index ? "page" : undefined}
          aria-label={`문항 ${item.index + 1} ${item.topic ?? item.title}, ${STATUS_LABELS[item.status]}`}
          title={`${item.topic ?? item.title} · ${STATUS_LABELS[item.status]}${item.length ? ` · ${item.length.toLocaleString()}자` : ""}`}
          className={tab(active === item.index)}
        >
          <span className="tabular-nums">{String(item.index + 1).padStart(2, "0")}</span>
          <span className="max-w-[9rem] truncate">{item.topic ?? item.title}</span>
          <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[item.status])} aria-hidden />
        </button>
      ))}
    </nav>
  );
}
