import { SectionTitle } from "@/components/common/SectionTitle";
import { ArrowRight, Check, CheckCircle2, PenLine, ChevronsDownUp, ChevronsUpDown, Copy, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ToolbarButton, ToolbarDivider } from "./ToolbarButton";
import { REVIEW_MIN, STATUS_DOT, STATUS_LABELS, countChars, type EssayStatus } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export type OverviewRow = {
  index: number;
  title: string;
  /** 문항 원문에서 뽑은 주제(지원동기 등). 없으면 title을 쓴다 */
  topic?: string | null;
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
  /** 경험 목록 카드 안, 경험 입력 아래에 붙는 「내 자료가 이 공고에 맞는지 보기」 */
  fitCard?: ReactNode;
  onReviewAll: () => void;
  reviewingAll: { done: number; total: number } | null;
  onClearAll: () => void;
};

/** 「전체」 탭 왼쪽: 문항별 요약, 경험 목록(모든 탭 공유), 모든 문항 점검, 전체 지우기 */
export function OverviewTab({ rows, onOpen, experiencesBox, fitCard, onReviewAll, reviewingAll, onClearAll }: Props) {
  const ready = rows.filter((r) => countChars(r.draft) >= REVIEW_MIN);
  const [openSet, setOpenSet] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const toggleOpen = (i: number) =>
    setOpenSet((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  // 제출본처럼 문항 제목과 글을 차례로 이어 붙여 복사한다
  const copyAll = async () => {
    const text = rows.filter((r) => r.draft.trim()).map((r) => `[${r.title}]${String.fromCharCode(10)}${r.draft.trim()}`).join(String.fromCharCode(10, 10));
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-9">
      <section aria-label="문항별 요약" className="flex flex-col gap-2">
        {/* 문항 목록 하나: 각 줄은 요약(상태·분량)이고, 눌러서 그 자리에서 작성한 글을 펼쳐 본다 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle count={rows.length} unit="개">문항</SectionTitle>
          <div className="flex flex-wrap items-center gap-3">
            <ToolbarButton onClick={() => setOpenSet(openSet.size === rows.length ? new Set() : new Set(rows.map((r) => r.index)))}>
              {openSet.size === rows.length ? <ChevronsDownUp /> : <ChevronsUpDown />}
              {openSet.size === rows.length ? "모두 접기" : "모두 펼치기"}
            </ToolbarButton>
            <ToolbarDivider />
            <ToolbarButton tone={copied ? "done" : "default"} onClick={() => void copyAll()} disabled={!rows.some((r) => r.draft.trim())}>
              {copied ? <Check /> : <Copy />}
              {copied ? "복사했어요" : "전체 복사"}
            </ToolbarButton>
            <ToolbarDivider />
            <ToolbarButton tone="danger" onClick={() => setConfirmClear(true)} disabled={confirmClear}>
              <Trash2 />작성 내용 모두 지우기
            </ToolbarButton>
          </div>
        </div>
        {/* 한 번 누르면 바로 지우지 않고, 그 자리에서 다시 확인한 뒤에만 지운다 */}
        {confirmClear && (
          <div role="alertdialog" aria-label="작성 내용 삭제 확인" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ineligible-line bg-ineligible-soft px-3 py-2">
            <span className="text-xs font-bold text-ineligible">초안·구성·소재·점검 결과·경험 목록이 이 브라우저에서 모두 지워져요. 정말 지울까요?</span>
            <span className="flex items-center gap-2">
              <Button
                className="h-8 px-3.5 text-[13px] bg-ineligible-solid text-white hover:bg-ineligible"
                onClick={() => {
                  setConfirmClear(false);
                  onClearAll();
                }}
              >
                지우기
              </Button>
              <Button className="h-8 px-3.5 text-[13px]" variant="outline" onClick={() => setConfirmClear(false)}>취소</Button>
            </span>
          </div>
        )}
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border bg-white">
          {rows.map((r) => {
            const open = openSet.has(r.index);
            return (
              <li key={r.index}>
                <div className="flex items-center">
                  <button type="button" aria-expanded={open} aria-label={`${r.topic ?? r.title} 작성한 글 ${open ? "접기" : "펼치기"}`} onClick={() => toggleOpen(r.index)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-purple-50 sm:px-5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line font-display text-sm font-bold tabular-nums text-ink">{String(r.index + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-wrap-ko block text-sm font-bold text-ink">{r.topic ?? r.title}</span>
                      <span className="text-xs tabular-nums text-ink-muted">{countChars(r.draft).toLocaleString()}자{r.limitText ? ` · ${r.limitText}` : ""}{r.hasCarryOver ? " · 나눈 소재 있음" : ""}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-ink-sub">
                      <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[r.status])} />{STATUS_LABELS[r.status]}
                    </span>
                    <span className="w-10 shrink-0 text-right text-xs font-bold text-primary sm:mr-0">{open ? "접기" : "펼치기"}</span>
                  </button>
                </div>
                {open && (
                  <div className="flex flex-col gap-2 border-t border-slate-100 bg-purple-50/60 px-4 py-3.5 sm:px-5">
                    {r.draft.trim() ? (
                      <p className="text-wrap-ko whitespace-pre-wrap text-[13px] leading-7 text-ink">{r.draft}</p>
                    ) : (
                      <p className="text-xs text-ink-muted">아직 쓴 글이 없어요.</p>
                    )}
                    <Button className="h-8 px-3.5 text-[13px] w-fit" onClick={() => onOpen(r.index)}>
                      <PenLine className="h-3.5 w-3.5" />{r.draft.trim() ? "이어서 쓰기" : "이 문항 쓰기"}<ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                    {r.plan && (
                      <details className="text-xs text-ink-sub">
                        <summary className="cursor-pointer font-semibold text-brand">소재 찾기에서 정리한 소재·구성 보기</summary>
                        <p className="text-wrap-ko mt-1 whitespace-pre-wrap rounded-lg bg-brand-soft/50 px-3 py-2 text-[13px] leading-6">{r.plan}</p>
                      </details>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onReviewAll} disabled={!!reviewingAll || ready.length === 0}>
            {reviewingAll ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {reviewingAll ? `점검하고 있어요 (${reviewingAll.done}/${reviewingAll.total})` : `작성한 문항 모두 점검 (${ready.length}개)`}
          </Button>
          <span className="text-xs text-ink-muted">문항마다 한 번씩 점검해서 문항 수만큼 크레딧이 들어요.</span>
        </div>
      </section>

      <section aria-label="경험 목록" className="rounded-xl border bg-white px-4 py-5 sm:px-5">
        <div className="flex flex-col gap-4">
          {experiencesBox}
          {fitCard}
        </div>
      </section>
    </div>
  );
}
