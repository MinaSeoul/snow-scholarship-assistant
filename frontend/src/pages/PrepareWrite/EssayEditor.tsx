import { Check, Copy, Info, LoaderCircle, PenLine, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ToolbarButton, ToolbarDivider } from "./ToolbarButton";
import {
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
  /** 채팅 한 턴(소재 찾기 대화 + 반영·수정). 학생에게 보일 답을 돌려준다 */
  onChat?: (message: string, history: { role: "user" | "assistant"; content: string }[]) => Promise<string>;
  /** 채팅으로 글이 바뀐 직후 이전 글로 되돌릴 수 있는지, 되돌리기 */
  canUndo?: boolean;
  onUndo?: () => void;
  saving: boolean; // 자동저장 대기 중
  onSave: () => void;
  number: number; // 문항 번호(1부터). 탭의 「01 지원동기」와 같은 모양으로 보인다
  title: string;
  prompt: string | null; // 문항 원문. 문항이 없는 공고는 null
  promptSummary?: string | null; // 공고 데이터에 미리 저장된 문항 요약(평가 요소 이름처럼 짧은 명사구). 점검 전에도 이것을 보여 준다
  formsNote: string | null; // 문항이 첨부 양식에만 있을 때 안내
  announcedLimit: string | null; // 공고 데이터의 문항별 분량
  criteria: { label: string; weight: string | null }[];
  essay: WritingEssay;
  onChange: (patch: Partial<WritingEssay>) => void;
  onReview: () => void;
  reviewing: boolean;
  reviewError: string | null;
  otherTitles: string[]; // 함께 보낼 다른 문항 초안의 제목
  essayTitle: (index: number) => string;
  draftPanel?: ReactNode; // 「내 자료로 초안 만들기」 (AI 활용 규정이 없는 공고에서도 항상 선택 사항)
};

/** 문항 하나의 초안 편집기와 점검. 링커리어 자소서 화면처럼 문항 카드 → 큰 편집기 → 글자 수·분량 정하기 → 점검. */
export function EssayEditor(props: Props) {
  const { essay, onChange, announcedLimit } = props;
  const [copied, setCopied] = useState(false);
  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(essay.draft.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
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
  const stale = !!essay.review && essay.reviewedDraft !== essay.draft;

  const topic = essayTopic(props.prompt);
  const questionText = props.prompt?.trim() || null;
  // 다른 요소 이름처럼 짧게: 공고 데이터의 문항 요약 → 점검 챗봇이 줄여 준 이름 → (둘 다 없으면) 문항 원문의 첫 문장을 28자까지만, 나머지는 말줄임 (전체는 마우스를 올리면 보인다)
  const questionLabel = props.promptSummary?.trim() || essay.review?.question_summary || (questionText ? (() => { const first = questionText.split(/(?<=[.?!。])\s|\n/)[0].replace(/[.。]$/, ""); return first.length > 28 ? `${first.slice(0, 28)}…` : first; })() : "");
  return (
    <div className="flex min-w-0 flex-col gap-9">
      {/* 문항 제목: 모든 문항이 같은 모양(번호 + 주제). 길게 적힌 문항 원문은 아래 「초안 쓰기」 안내로 둔다 */}
      <div className="flex flex-col gap-2.5">
        {/* 탭의 「01 지원동기」와 같은 제목: 주제가 없는 문항은 문항 이름이 그 자리에 온다 */}
        <h2 className="flex items-baseline gap-2.5 text-2xl font-extrabold text-ink">
          <span className="tabular-nums">{String(props.number).padStart(2, "0")}</span>
          {topic ?? shortEssayTitle(props.title, props.number - 1)}
        </h2>
      </div>

      {props.draftPanel}

      {/* 편집기 */}
      <section aria-label="초안 쓰기" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={SECTION_TITLE}>초안 쓰기</h3>
        <div className="flex items-center gap-3">
        <ToolbarButton tone={copied ? "done" : "default"} onClick={() => void copyDraft()} disabled={!essay.draft.trim()}>
          {copied ? <Check /> : <Copy />}
          {copied ? "복사했어요" : "초안 복사"}
        </ToolbarButton>
        <ToolbarDivider />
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

      {props.canUndo && props.onUndo && (
        <button type="button" onClick={props.onUndo} className="self-start rounded-md border px-3 py-1.5 text-sm font-semibold text-ink-sub hover:bg-surface-muted">
          채팅으로 고치기 전의 글로 되돌리기
        </button>
      )}
      {props.onChat && <DraftChat hasDraft={!!essay.draft.trim()} onChat={props.onChat} />}

      {/* 점검: 흰 카드 하나에 소제목·버튼·결과 */}
      <section aria-label="평가 요소 기준 점검" className="flex flex-col gap-3 rounded-xl border bg-white px-4 py-5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={SECTION_TITLE}>평가 요소 기준 점검</h3>
          <Button className="h-8 px-3.5 text-[13px]" onClick={props.onReview} disabled={props.reviewing || countChars(essay.draft) < REVIEW_MIN || !!(essay.review && !stale)} title={essay.review && !stale ? "이미 점검한 초안이에요. 초안을 고치면 다시 점검받을 수 있어요." : undefined}>
            {props.reviewing && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            {props.reviewing ? "점검하고 있어요" : "점검받기"}
          </Button>
        </div>
        <p className={`${ITEM_TEXT}`}>공고의 평가 요소 기준으로 내 초안을 살펴보고, 총평과 고치면 좋을 점을 알려 줘요.</p>
        {!questionText && (
          <p className="flex items-start gap-2 text-[13px] leading-6 text-ink-sub">
            <Info className="mt-1 h-3.5 w-3.5 shrink-0" />{props.formsNote ?? "공고에서 문항을 찾지 못했어요. 양식의 문항을 보며 써 주세요."}
          </p>
        )}
        {(props.criteria.length > 0 || questionText) && (
          <div className="flex flex-col gap-1.5">
            <h4 className="text-[13px] font-bold text-purple-600">이 문항의 평가 요소 <span className="tabular-nums">{props.criteria.length + (questionText ? 1 : 0)}개</span></h4>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {/* 문항 원문이 요구하는 것도 다른 요소와 같은 짧은 이름으로 맨 앞에 둔다(원문은 마우스를 올리면 보인다) */}
              {questionText && (
                <li className="max-w-full truncate text-sm font-semibold text-ink" title={questionText}>{questionLabel}</li>
              )}
              {props.criteria.map((c, i) => (
                <li key={`${c.label}-${i}`} className="text-wrap-ko text-sm font-semibold text-ink">
                  {c.label}{c.weight && <span className="ml-1.5 text-xs font-bold text-ink-muted">{c.weight}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {countChars(essay.draft) < REVIEW_MIN && <span className="flex items-center gap-1 text-sm text-ink-muted"><PenLine className="h-4 w-4" />{REVIEW_MIN}자 이상 쓰면 점검할 수 있어요.</span>}
        {props.reviewError && <span className="text-sm text-ineligible">{props.reviewError}</span>}
        {essay.review && (
          <div className="border-t border-slate-100 pt-4">
            <ReviewResult result={essay.review} essayTitle={props.essayTitle} />
          </div>
        )}
      </section>
    </div>
  );
}
