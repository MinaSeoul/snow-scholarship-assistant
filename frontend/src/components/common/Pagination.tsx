import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** 보여 줄 페이지 번호: 첫·끝 페이지와 지금 페이지 앞뒤 1쪽, 사이가 비면 "…" */
export function pageWindow(page: number, totalPages: number): (number | "gap")[] {
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) result.push(p - sorted[i - 1] === 2 ? p - 1 : "gap");
    result.push(p);
  });
  return result;
}

const PAGE_BUTTON =
  "inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300 disabled:cursor-not-allowed disabled:opacity-40";
const PAGE_OFF = "border-slate-200 bg-white text-ink-sub hover:bg-purple-100";
const PAGE_ON = "border-primary bg-primary text-white";

export function Pagination({ page, totalPages, onChange, className }: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  className?: string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="페이지 이동" className={cn("flex items-center justify-center gap-1.5", className)}>
      <button
        type="button"
        className={cn(PAGE_BUTTON, PAGE_OFF)}
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        aria-label="이전 페이지"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      {pageWindow(page, totalPages).map((p, i) =>
        p === "gap" ? (
          <span key={`gap-${i}`} aria-hidden className="px-1 text-sm text-slate-400">…</span>
        ) : (
          <button
            key={p}
            type="button"
            className={cn(PAGE_BUTTON, p === page ? PAGE_ON : PAGE_OFF)}
            onClick={() => onChange(p)}
            aria-current={p === page ? "page" : undefined}
            aria-label={`${p}페이지`}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        className={cn(PAGE_BUTTON, PAGE_OFF)}
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
        aria-label="다음 페이지"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </nav>
  );
}
