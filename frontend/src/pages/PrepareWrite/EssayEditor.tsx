import { ArrowRightLeft, Check, CheckCircle2, Copy, Info, Minus, LoaderCircle, NotebookPen, PenLine, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { CriterionFeedback } from "@/api/client";
import { Button } from "@/components/ui/button";
import { ToolbarButton } from "./ToolbarButton";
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
  normalizeLimitInput,
  shortEssayTitle,
  type WritingEssay,
} from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";
import { ITEM_TEXT } from "@/components/common/DetailParts";
import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { DraftChat } from "./DraftChat";
import { SaveBar } from "./SaveBar";
import { ReviewResult } from "./ReviewResult";

type Props = {
  /** 채팅으로 초안 고치기: 요청을 처리하는 함수 (고친 결과 안내 문구를 돌려준다). 없으면 채팅을 그리지 않는다 */
  onRevise?: (request: string) => Promise<string>;
  saving: boolean; // 자동저장 대기 중
  onSave: () => void;
  number: number; // 문항 번호(1부터). 탭의 「01 지원동기」와 같은 모양으로 보인다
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

/** 평가 요소 한 줄 앞의 표시. 자격 조건 목록(공고 상세)과 같은 체크·물음표·줄표 */
function criterionTone(status: CriterionFeedback["status"] | undefined): { icon: ReactNode; className: string } {
  if (status === "충족") return { icon: <Check className="h-5 w-5" strokeWidth={2.75} />, className: "text-eligible" };
  if (status === "보완 필요") return { icon: "?", className: "text-primary" };
  return { icon: <Minus className="h-5 w-5" strokeWidth={2.75} />, className: "text-slate-500" };
}

/** 문항 하나의 초안 편집기와 점검. 링커리어 자소서 화면처럼 문항 카드 → 큰 편집기 → 글자 수·분량 정하기 → 점검. */
export function EssayEditor(props: Props) {
  const { essay, onChange, announcedLimit } = props;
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
  const limitText = announcedLimit ?? (normalizeLimitInput(essay.limitOverride) || null);
  const limit = parseLimit(limitText);
  const unitWord = limit?.unit === "bytes" ? "바이트" : "자";
  const length = limit ? measure(essay.draft, limit.unit) : countChars(essay.draft);
  const state = limitState(length, limit);
  // 분량 안내는 말로: "718자 · 최소 분량을 채웠어요", "718자 · 282자 남았어요"처럼 숫자 둘을 나란히 두지 않는다
  const remainText =
    !limit || length === 0
      ? null
      : state === "over" && limit.max != null
        ? `${(length - limit.max).toLocaleString()}${unitWord} 넘었어요`
        : state === "under" && limit.min != null
          ? `${(limit.min - length).toLocaleString()}${unitWord} 더 필요해요`
          : limit.min != null && limit.max != null
            ? "분량 안이에요"
            : limit.min != null
              ? "최소 분량을 채웠어요"
              : limit.max != null
                ? `${(limit.max - length).toLocaleString()}${unitWord} 남았어요`
                : null;
  const feedback = new Map((essay.review?.criteria ?? []).map((c: CriterionFeedback) => [c.criterion, c]));
  const stale = !!essay.review && essay.reviewedDraft !== essay.draft;

  const topic = essayTopic(props.prompt);
  return (
    <div className="flex min-w-0 flex-col gap-9">
      {/* 문항 카드: 지금 어느 문항을 쓰는지 한눈에 보이게 제목을 크게, 문항 원문은 색 있는 카드로 */}
      <div className="flex flex-col gap-2.5">
        {/* 탭의 「01 지원동기」와 같은 제목: 주제가 없는 문항은 문항 이름이 그 자리에 온다 */}
        <h2 className="flex items-baseline gap-2.5 text-2xl font-extrabold text-ink">
          <span className="tabular-nums">{String(props.number).padStart(2, "0")}</span>
          {topic ?? shortEssayTitle(props.title, props.number - 1)}
        </h2>
        {props.prompt && !topic ? (
          <p className={`${ITEM_TEXT} rounded-xl border bg-white px-4 py-3.5 sm:px-5`}>{props.prompt}</p>
        ) : !topic && (
          <p className={`${ITEM_TEXT} flex items-start gap-2 rounded-xl border bg-white px-4 py-3.5 sm:px-5`}>
            <Info className="mt-0.5 h-4 w-4 shrink-0" />{props.formsNote ?? "공고에서 문항을 찾지 못했어요. 양식의 문항을 보며 써 주세요."}
          </p>
        )}
      </div>

      {/* 소재 찾기 정리: 코치의 소재 메모·글의 구성(없으면 전체에서 나눈 소재)을 쓰는 동안 보이게 */}
      {note && (
        <details className="rounded-xl border bg-white px-4 py-3.5 sm:px-5" open>
          <summary className="flex cursor-pointer items-center justify-between gap-2 font-bold text-slate-900">
            <span className="flex items-center gap-1.5">
              {essay.plan ? <NotebookPen className="h-5 w-5 text-brand" /> : <ArrowRightLeft className="h-5 w-5 text-brand" />}
              <span className="font-display text-base">{essay.plan ? "소재 찾기에서 정리한 메모·구성" : "전체에서 이 문항에 나눈 소재"}</span>
            </span>
            <ToolbarButton
              tone={copiedNote ? "done" : "default"}
              onClick={(e) => {
                e.preventDefault();
                void copyNote();
              }}
            >
              {copiedNote ? <Check /> : <Copy />}
              {copiedNote ? "복사했어요" : "복사"}
            </ToolbarButton>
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
        <div className="flex flex-col gap-1.5">
        {/* 개수와 점검 결과는 박스 밖 오른쪽 위에 */}
        <p className="text-wrap-ko pr-1 text-right text-sm text-slate-500"><span className="font-bold tabular-nums text-primary">{props.criteria.length}개</span>{essay.review ? " · 점검 결과" : ""}</p>
        <details className="group overflow-hidden rounded-xl border bg-white" open={!!essay.review}>
          <summary className="flex cursor-pointer list-none items-center gap-4 px-4 py-3.5 transition-colors hover:bg-purple-50 after:hidden sm:px-5 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1 font-display text-base font-bold text-slate-900">공고에서 뽑은 평가 요소</span>
            <span className="shrink-0 text-xs font-bold text-primary"><span className="group-open:hidden">펼치기</span><span className="hidden group-open:inline">접기</span></span>
          </summary>
          <ul className="flex flex-col gap-3 border-t border-slate-100 px-4 py-4 sm:px-5">
            {props.criteria.map((c, i) => {
              const fb = feedback.get(c.label);
              return (
                <li key={`${c.label}-${i}`} className="flex flex-col gap-1.5">
                  <div className="flex items-start gap-3">
                    {/* 자격 조건과 같은 표시: 충족은 초록 체크, 그 밖에는 물음표·줄표 (점검 전에는 줄표) */}
                    <span aria-hidden className={cn("grid h-7 w-6 shrink-0 place-items-center text-lg font-extrabold", criterionTone(fb?.status).className)}>
                      {criterionTone(fb?.status).icon}
                    </span>
                    <span className="sr-only">{fb?.status ?? "점검 전"}</span>
                    <span className="text-wrap-ko min-w-0 flex-1 text-[15px] font-bold leading-7 text-slate-900">{c.label}</span>
                    {c.weight && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-ink-sub">{c.weight}</span>}
                    {fb && (fb.status === "서류로 평가" || fb.status === "면접으로 평가") && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", CRITERION_STYLES[fb.status])}>{fb.status}</span>}
                  </div>
                  {fb?.evidence && <p className="text-wrap-ko ml-9 border-l-2 border-brand-line pl-3 text-[13px] leading-6 text-ink-sub">내 초안: “{fb.evidence}”</p>}
                  {fb?.advice && <p className="text-wrap-ko ml-9 text-[13px] leading-6 text-ink">{fb.advice}</p>}
                </li>
              );
            })}
          </ul>
        </details>
        </div>
      )}

      {props.draftPanel}

      {/* 편집기 */}
      <section aria-label="초안 쓰기" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={SECTION_TITLE}>초안 쓰기</h3>
        {/* 「전체」 탭의 「작성 내용 모두 지우기」와 같은 글자 버튼 */}
        <ToolbarButton
          tone="danger"
          onClick={() => {
            if (window.confirm("이 문항의 초안과 점검 결과를 지울까요?")) onChange({ draft: "", review: null, reviewedDraft: null });
          }}
          disabled={!essay.draft && !essay.review}
        >
          <Trash2 />초안 지우기
        </ToolbarButton>
      </div>
      <div className="flex flex-col rounded-xl border bg-white focus-within:border-brand">
        <textarea
          value={essay.draft}
          onChange={(e) => onChange({ draft: e.target.value.slice(0, DRAFT_MAX) })}
          rows={14}
          aria-label={`${props.title} 초안`}
          placeholder="직접 쓴 초안을 입력하세요."
          className="text-wrap-ko h-[520px] w-full resize-none overflow-y-auto rounded-t-2xl bg-transparent px-5 py-4 text-[15px] leading-8 text-ink outline-none placeholder:text-ink-muted"
        />
        <SaveBar className="border-t border-line px-4 py-2.5" saving={props.saving} onSave={props.onSave} count={
          <div
            className="flex items-center gap-3"
            title={[remainText, limit?.unit === "bytes" ? "바이트 기준" : `공백 포함 · 공백 제외 ${countCharsNoSpace(essay.draft).toLocaleString()}자`].filter(Boolean).join(" · ")}
          >
            <span className="flex items-baseline gap-1 tabular-nums">
              <span className={cn("text-lg font-extrabold", state === "over" ? "text-ineligible" : state === "under" ? "text-primary" : "text-ink")}>
                {length.toLocaleString()}
              </span>
              <span className="text-sm text-ink-sub">{limitText ? `/ ${limitText}` : unitWord}</span>
            </span>
          </div>
        } />
      </div>
      </section>

      {props.onRevise && <DraftChat hasDraft={!!essay.draft.trim()} onRevise={props.onRevise} />}

      {/* 점검: 흰 카드 하나에 소제목·버튼·결과 */}
      <section aria-label="평가 요소 기준 점검" className="flex flex-col gap-3 rounded-xl border bg-white px-4 py-5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={SECTION_TITLE}>평가 요소 기준 점검</h3>
          <Button className="h-8 px-3.5 text-[13px]" onClick={props.onReview} disabled={props.reviewing || countChars(essay.draft) < REVIEW_MIN}>
            {props.reviewing ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {props.reviewing ? "점검하고 있어요" : "점검받기"}
          </Button>
        </div>
        <p className={`${ITEM_TEXT}`}>공고의 평가 요소 기준으로 내 초안을 살펴보고, 총평과 고치면 좋을 점을 알려 줘요.</p>
        {(essay.plan || essay.carryOver) && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={props.usePlan} onChange={(e) => props.onUsePlan(e.target.checked)} />
            소재 찾기에서 정리한 소재·구성을 초안 만들기와 점검에 반영해요
          </label>
        )}
        {countChars(essay.draft) < REVIEW_MIN && <span className="flex items-center gap-1 text-sm text-ink-muted"><PenLine className="h-4 w-4" />{REVIEW_MIN}자 이상 쓰면 점검할 수 있어요.</span>}
        {props.reviewError && <span className="text-sm text-ineligible">{props.reviewError}</span>}
        {essay.review && (
          <div className="border-t border-slate-100 pt-4">
            <ReviewResult result={essay.review} essayTitle={props.essayTitle} stale={stale} />
          </div>
        )}
      </section>
    </div>
  );
}
