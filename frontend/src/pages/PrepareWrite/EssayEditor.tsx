import { ArrowRightLeft, Check, CheckCircle2, ClipboardCopy, Info, LoaderCircle, NotebookPen, PenLine, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { CriterionFeedback } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  CRITERION_STYLES,
  DRAFT_MAX,
  REVIEW_MIN,
  countBytes,
  countChars,
  countCharsNoSpace,
  limitState,
  measure,
  parseLimit,
  essayTopic,
  shortEssayTitle,
  type WritingEssay,
} from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";
import { ReviewResult } from "./ReviewResult";

type Props = {
  title: string;
  prompt: string | null; // 문항 원문. 문항이 없는 공고는 null
  formsNote: string | null; // 문항이 첨부 양식에만 있을 때 안내
  announcedLimit: string | null; // 공고 데이터의 문항별 분량
  criteria: { label: string; weight: string | null }[];
  essay: WritingEssay;
  onChange: (patch: Partial<WritingEssay>) => void;
  onReview: () => void;
  reviewing: boolean;
  reviewError: string | null;
  usePlan: boolean;
  onUsePlan: (value: boolean) => void;
  otherTitles: string[]; // 함께 보낼 다른 문항 초안의 제목
  essayTitle: (index: number) => string;
  draftPanel?: ReactNode; // 「내 자료로 초안 만들기」 (AI 활용 규정이 없는 공고에서도 항상 선택 사항)
};

/** 문항 하나의 초안 편집기와 점검. 링커리어 자소서 화면처럼 문항 카드 → 큰 편집기 → 글자 수·글자수 변경 → 점검. */
export function EssayEditor(props: Props) {
  const { essay, onChange, announcedLimit } = props;
  const [editingLimit, setEditingLimit] = useState(false);
  const [copiedNote, setCopiedNote] = useState(false);
  const note = essay.plan ?? essay.carryOver;
  const copyNote = async () => {
    if (!note) return;
    try {
      await navigator.clipboard.writeText(note);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 2000);
    } catch {
      setCopiedNote(false);
    }
  };
  const limitText = announcedLimit ?? (essay.limitOverride.trim() || null);
  const limit = parseLimit(limitText);
  const unitWord = limit?.unit === "bytes" ? "바이트" : "자";
  const length = limit ? measure(essay.draft, limit.unit) : countChars(essay.draft);
  const state = limitState(length, limit);
  const target = limit?.max ?? limit?.min ?? null;
  const feedback = new Map((essay.review?.criteria ?? []).map((c: CriterionFeedback) => [c.criterion, c]));
  const stale = !!essay.review && essay.reviewedDraft !== essay.draft;

  const topic = essayTopic(props.prompt);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* 문항 카드: 지금 어느 문항을 쓰는지 한눈에 보이게 제목을 크게, 문항 원문은 색 있는 카드로 */}
      <div className="flex flex-col gap-2.5">
        {topic ? (
          <>
            <p className="text-[13px] font-bold text-ink-muted">{shortEssayTitle(props.title, 0)}</p>
            <h2 className="-mt-1.5 text-2xl font-extrabold text-brand-deep">{topic}</h2>
          </>
        ) : (
          <h2 className="text-xl font-extrabold text-ink">{shortEssayTitle(props.title, 0)}</h2>
        )}
        {props.prompt && !topic ? (
          <p className="text-wrap-ko rounded-xl border-l-4 border-brand bg-brand-soft/50 px-4 py-3.5 text-[15px] font-medium leading-7 text-ink">{props.prompt}</p>
        ) : !topic && (
          <p className="flex items-start gap-2 rounded-xl bg-sunken px-4 py-3 text-[13px] leading-6 text-ink-sub">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />{props.formsNote ?? "공고에서 문항을 찾지 못했어요. 양식의 문항을 보며 써 주세요."}
          </p>
        )}
      </div>

      {/* 소재 찾기 정리: 코치의 소재 메모·글의 구성(없으면 전체에서 나눈 소재)을 쓰는 동안 보이게 */}
      {note && (
        <details className="rounded-xl border border-brand-line bg-brand-soft/40 px-3.5 py-2.5" open>
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-[13px] font-bold text-brand">
            <span className="flex items-center gap-1.5">
              {essay.plan ? <NotebookPen className="h-4 w-4" /> : <ArrowRightLeft className="h-4 w-4" />}
              <span className="text-sm">{essay.plan ? "소재 찾기에서 정리한 메모·구성" : "전체에서 이 문항에 나눈 소재"}</span>
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                void copyNote();
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
            >
              {copiedNote ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
              {copiedNote ? "복사했어요" : "복사"}
            </button>
          </summary>
          {essay.plan ? (
            <p className="text-wrap-ko mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap text-[13px] leading-6 text-ink-sub">{note}</p>
          ) : (
            // 나눈 소재: 문항 탭 안에서는 "- 문항 0 (자기소개서 1):" 머리가 중복이라 떼고, 소재를 굵게 보여 준다
            <ul className="mt-2 flex flex-col gap-1.5">
              {note.split("\n").filter((l) => l.trim()).map((line, i) => (
                <li key={i} className="text-wrap-ko text-sm font-semibold leading-6 text-ink">
                  {line.replace(/^\s*-\s*문항\s*\d+\s*(\([^)]*\))?\s*:\s*/, "")}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      {props.criteria.length > 0 && (
        <details className="group rounded-xl border border-line px-3.5 py-2.5" open={!!essay.review}>
          <summary className="cursor-pointer text-[13px] font-bold text-ink-sub">
            공고에서 뽑은 평가 요소 {props.criteria.length}개{essay.review ? " · 점검 결과" : ""}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {props.criteria.map((c, i) => {
              const fb = feedback.get(c.label);
              return (
                <li key={`${c.label}-${i}`} className="flex flex-col gap-1.5">
                  <div className="flex items-start gap-2.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft font-display text-xs font-bold text-brand">{i + 1}</span>
                    <span className="text-wrap-ko min-w-0 flex-1 text-sm font-bold text-ink">{c.label}</span>
                    {c.weight && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-ink-sub">{c.weight}</span>}
                    {fb && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", CRITERION_STYLES[fb.status])}>{fb.status}</span>}
                  </div>
                  {fb?.evidence && <p className="text-wrap-ko ml-8 border-l-2 border-brand-line pl-3 text-[13px] leading-6 text-ink-sub">내 초안: “{fb.evidence}”</p>}
                  {fb?.advice && <p className="text-wrap-ko ml-8 text-[13px] leading-6 text-ink">{fb.advice}</p>}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {props.draftPanel}

      {/* 편집기 */}
      <div className="flex flex-col rounded-2xl border border-line bg-white focus-within:border-brand">
        <textarea
          value={essay.draft}
          onChange={(e) => onChange({ draft: e.target.value.slice(0, DRAFT_MAX) })}
          rows={14}
          aria-label={`${props.title} 초안`}
          placeholder="직접 쓴 초안을 입력하세요."
          className="text-wrap-ko min-h-[320px] w-full resize-y rounded-t-2xl bg-transparent px-5 py-4 text-[15px] leading-8 text-ink outline-none placeholder:text-ink-muted"
        />
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-line px-4 py-2.5">
          <span className="text-xs tabular-nums text-ink-muted">
            공백 제외 {countCharsNoSpace(essay.draft).toLocaleString()}자 · {countBytes(essay.draft).toLocaleString()}바이트
          </span>
          <span className={cn("text-base font-bold tabular-nums", state === "over" ? "text-ineligible" : state === "under" ? "text-check" : "text-ink")}>
            {length.toLocaleString()}{unitWord}
            {target != null && <span className="font-medium text-ink-sub">/{target.toLocaleString()}{unitWord}</span>}
          </span>
          <span className="text-xs text-ink-muted">
            {limit ? `(${limit.unit === "bytes" ? "바이트" : "공백 포함"}${limit.min != null ? " · 이상" : ""})` : "(공백 포함)"}
          </span>
          {announcedLimit ? (
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand" title="공고에 적힌 분량">{announcedLimit}</span>
          ) : editingLimit ? (
            <input
              autoFocus
              value={essay.limitOverride}
              onChange={(e) => onChange({ limitOverride: e.target.value.slice(0, 40) })}
              onBlur={() => setEditingLimit(false)}
              onKeyDown={(e) => e.key === "Enter" && setEditingLimit(false)}
              placeholder="예: 1,000자 이내"
              aria-label="분량 제한"
              className="h-8 w-36 rounded-lg border border-slate-300 bg-white px-2 text-xs outline-none focus:border-brand"
            />
          ) : (
            <button type="button" onClick={() => setEditingLimit(true)} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-ink-sub hover:bg-purple-50" title="공고 데이터에 분량이 없어요. 양식에 적힌 분량을 넣으면 정확히 세어 드려요.">
              {essay.limitOverride.trim() ? `${essay.limitOverride.trim()} · 글자수 변경` : "글자수 변경"}
            </button>
          )}
        </div>
      </div>

      {/* 점검 */}
      <div className="flex flex-col gap-2">
        {(essay.plan || essay.carryOver || props.otherTitles.length > 0) && (
          <div className="flex flex-col gap-1 text-xs text-ink-sub">
            {(essay.plan || essay.carryOver) && (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={props.usePlan} onChange={(e) => props.onUsePlan(e.target.checked)} />
                소재 찾기에서 정리한 소재·구성을 초안 만들기와 점검에 반영해요
              </label>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="lg" onClick={props.onReview} disabled={props.reviewing || countChars(essay.draft) < REVIEW_MIN}>
            {props.reviewing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {props.reviewing ? "점검하고 있어요" : "평가 요소 기준으로 점검받기"}
          </Button>
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              if (window.confirm("이 문항의 초안과 점검 결과를 지울까요?")) onChange({ draft: "", review: null, reviewedDraft: null });
            }}
            disabled={!essay.draft && !essay.review}
          >
            <Trash2 className="h-4 w-4" />초안 지우기
          </Button>
        </div>
        {countChars(essay.draft) < REVIEW_MIN && <span className="flex items-center gap-1 text-xs text-ink-muted"><PenLine className="h-3.5 w-3.5" />{REVIEW_MIN}자 이상 쓰면 점검할 수 있어요.</span>}
        {props.reviewError && <span className="text-[13px] text-ineligible">{props.reviewError}</span>}
      </div>

      {essay.review && <ReviewResult result={essay.review} essayTitle={props.essayTitle} stale={stale} />}
    </div>
  );
}
