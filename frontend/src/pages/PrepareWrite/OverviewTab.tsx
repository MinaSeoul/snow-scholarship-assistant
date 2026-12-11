import { SectionTitle } from "@/components/common/SectionTitle";
import { Check, CheckCircle2, ChevronDown, ClipboardCopy, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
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
    <div className="flex min-w-0 flex-col gap-5">
      <section aria-label="문항별 요약" className="flex flex-col gap-2">
        <SectionTitle count={rows.length} unit="개">문항</SectionTitle>
        {/* 문항 목록 하나: 각 줄은 요약(상태·분량)이고, 눌러서 그 자리에서 작성한 글을 펼쳐 본다 */}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setOpenSet(openSet.size === rows.length ? new Set() : new Set(rows.map((r) => r.index)))}>
            {openSet.size === rows.length ? "모두 접기" : "모두 펼치기"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void copyAll()} disabled={!rows.some((r) => r.draft.trim())}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
            {copied ? "복사했어요" : "전체 복사"}
          </Button>
          {/* 한 번 누르면 바로 지우지 않고, 그 자리에서 다시 확인한 뒤에만 지운다 */}
          {confirmClear ? (
            <span role="alertdialog" aria-label="작성 내용 삭제 확인" className="ml-auto flex flex-wrap items-center gap-2 rounded-lg border border-ineligible-line bg-ineligible-soft px-3 py-1">
              <span className="text-xs font-bold text-ineligible">초안·구성·소재·점검 결과·경험 목록이 이 브라우저에서 모두 지워져요. 정말 지울까요?</span>
              <Button
                size="sm"
                className="bg-ineligible-solid text-white hover:bg-ineligible"
                onClick={() => {
                  setConfirmClear(false);
                  onClearAll();
                }}
              >
                지우기
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmClear(false)}>취소</Button>
            </span>
          ) : (
            <Button variant="outline" size="sm" className="ml-auto border-ineligible-line text-ineligible hover:bg-ineligible-soft" onClick={() => setConfirmClear(true)}>
              <Trash2 className="h-3.5 w-3.5" />이 장학금 작성 내용 모두 지우기
            </Button>
          )}
        </div>
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {rows.map((r) => {
            const open = openSet.has(r.index);
            return (
              <li key={r.index}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <button type="button" aria-expanded={open} aria-label={`${r.title} 작성한 글 ${open ? "접기" : "펼치기"}`} onClick={() => toggleOpen(r.index)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <ChevronDown className={cn("h-4 w-4 shrink-0 text-ink-muted transition-transform", !open && "-rotate-90")} />
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line font-display text-sm font-bold tabular-nums text-ink">{String(r.index + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-wrap-ko block text-sm font-bold text-ink">{r.title}</span>
                      <span className="text-xs tabular-nums text-ink-muted">{countChars(r.draft).toLocaleString()}자{r.limitText ? ` · ${r.limitText}` : ""}{r.hasCarryOver ? " · 나눈 소재 있음" : ""}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-ink-sub">
                      <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[r.status])} />{STATUS_LABELS[r.status]}
                    </span>
                  </button>
                  <Button variant="outline" size="sm" onClick={() => onOpen(r.index)}>열기</Button>
                </div>
                {open && (
                  <div className="flex flex-col gap-2 border-t border-line bg-sunken px-4 py-3">
                    {r.draft.trim() ? (
                      <p className="text-wrap-ko whitespace-pre-wrap text-[13px] leading-7 text-ink">{r.draft}</p>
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

      <section aria-label="경험 목록" className="rounded-2xl border border-line bg-sunken px-[18px] py-4">
        <div className="flex flex-col gap-4">
          {experiencesBox}
          {fitCard}
        </div>
      </section>
    </div>
  );
}
