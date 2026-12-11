import { SectionTitle } from "@/components/common/SectionTitle";
import { CheckCircle2, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REVIEW_MIN, STATUS_DOT, STATUS_LABELS, countChars, type EssayStatus } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export type OverviewRow = {
  index: number;
  title: string;
  prompt: string;
  limitText: string | null;
  draft: string;
  status: EssayStatus;
  hasCarryOver: boolean;
  /** 소재 찾기에서 정리한 소재 메모·구성 또는 전체에서 나눈 소재 */
  plan: string | null;
};

type Props = {
  rows: OverviewRow[];
  onOpen: (index: number) => void;
  experiencesBox: ReactNode;
  onReviewAll: () => void;
  reviewingAll: { done: number; total: number } | null;
  onClearAll: () => void;
};

/** 「전체」 탭 왼쪽: 문항별 요약, 경험 목록(모든 탭 공유), 모든 문항 점검, 전체 지우기 */
export function OverviewTab({ rows, onOpen, experiencesBox, onReviewAll, reviewingAll, onClearAll }: Props) {
  const ready = rows.filter((r) => countChars(r.draft) >= REVIEW_MIN);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section aria-label="문항별 요약" className="flex flex-col gap-2">
        <SectionTitle count={rows.length} unit="개">문항</SectionTitle>
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.index}>
              <button type="button" onClick={() => onOpen(r.index)} className="flex w-full items-start gap-3 rounded-xl border border-line px-4 py-3 text-left hover:border-brand-line hover:bg-purple-50">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line font-display text-sm font-bold tabular-nums text-ink">{String(r.index + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1">
                  <span className="text-wrap-ko block text-sm font-bold text-ink">{r.title}</span>
                  <span className="text-wrap-ko block text-[13px] leading-6 text-ink-sub">{r.prompt}</span>
                  {r.hasCarryOver && <span className="mt-1 inline-block rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">나눈 소재 있음</span>}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-sub">
                    <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[r.status])} />{STATUS_LABELS[r.status]}
                  </span>
                  <span className="text-xs tabular-nums text-ink-muted">{countChars(r.draft).toLocaleString()}자{r.limitText ? ` · ${r.limitText}` : ""}</span>
                </span>
              </button>
              {/* 이 장학금에 작성한 내용을 여기서 모두 볼 수 있게 문항마다 글과 소재 정리를 보여 준다 */}
              <div className="ml-11 mt-1.5 flex flex-col gap-1.5">
                {r.draft.trim() ? (
                  <p className="text-wrap-ko whitespace-pre-wrap rounded-lg bg-sunken px-3 py-2.5 text-[13px] leading-6 text-ink">{r.draft}</p>
                ) : (
                  <p className="text-xs text-ink-muted">아직 쓴 글이 없어요.</p>
                )}
                {r.plan && (
                  <details className="text-xs text-ink-sub">
                    <summary className="cursor-pointer font-semibold text-brand">소재 찾기에서 정리한 소재·구성 보기</summary>
                    <p className="text-wrap-ko mt-1 whitespace-pre-wrap rounded-lg bg-brand-soft/50 px-3 py-2 text-[13px] leading-6">{r.plan}</p>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onReviewAll} disabled={!!reviewingAll || ready.length === 0}>
            {reviewingAll ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {reviewingAll ? `점검하고 있어요 (${reviewingAll.done}/${reviewingAll.total})` : `작성한 문항 모두 점검 (${ready.length}개)`}
          </Button>
          <span className="text-xs text-ink-muted">문항마다 한 번씩 점검해서 문항 수만큼 크레딧이 들어요.</span>
          <Button
            variant="outline"
            className="ml-auto border-ineligible-line text-ineligible hover:bg-ineligible-soft"
            onClick={() => {
              if (window.confirm("이 장학금에서 쓴 초안, 구성, 나눈 소재, 점검 결과, 경험 목록을 모두 지울까요? 이 브라우저에서만 지워져요.")) onClearAll();
            }}
          >
            <Trash2 className="h-4 w-4" />이 장학금 작성 내용 모두 지우기
          </Button>
        </div>
      </section>

      <section aria-label="경험 목록" className="rounded-2xl border border-line bg-sunken px-[18px] py-4">
        {experiencesBox}
      </section>
    </div>
  );
}
