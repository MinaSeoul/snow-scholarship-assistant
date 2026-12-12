import { ArrowDownToLine, ArrowRight, ArrowRightLeft, Check, Copy, LayoutList, LoaderCircle, MessageCircleQuestion } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { feedbackApi, type ChatTurn } from "@/api/client";
import { BotBubble, BotMarkdown, UserBubble } from "@/components/chat/ChatParts";
import { Button } from "@/components/ui/button";
import { ToolbarButton } from "./ToolbarButton";
import { COACH_MESSAGE_MAX, COACH_START, COACH_SUMMARIZE, REVIEW_MIN, countChars, errorText } from "@/pages/Prepare/writing";

type Props = {
  scholarshipId: string;
  scope: "essay" | "all";
  essayIndex: number | null;
  /** 대화는 부모(작성 화면)가 문항별로 가지고 있어서 탭을 오가도 유지된다. 저장하지는 않는다. */
  turns: ChatTurn[];
  onTurns: (turns: ChatTurn[]) => void;
  experiences: string;
  /** 「전체」 소재 배분에서 이 문항에 나뉜 소재 (문항 범위에서만) */
  carryOver: string | null;
  /** 코치 답이 올 때마다 부모에 알린다 (글의 구성·소재 배분을 문항 상태에 저장) */
  onAnswer: (answer: string) => void;
  /** 이미 다른 문항에 나눈 소재(줄마다 "- 문항 N (제목): 소재"). 코치가 겹치지 않게 고르도록 매번 같이 보낸다 */
  otherMaterials?: string | null;
  /** 대화 시작 전 화면에 보여 줄 것 (경험 목록 입력 등) */
  intro?: ReactNode;
  /** 글의 구성 이후 학생이 쓴 문단을 이 문항 초안 끝에 넣는다 (문항 범위에서만) */
  onInsertDraft?: (text: string) => void;
  /** 이미 초안에 넣은 메시지 번호 (부모가 문항별로 보관, 탭을 오가도 유지) */
  inserted?: number[];
  onInserted?: (index: number) => void;
  /** 경험 목록 섹션의 시작 버튼이 올리는 신호. 값이 바뀌면 대화가 비어 있을 때 소재 찾기를 시작한다 */
  startToken?: number;
  /** 시작 신호 때 보낼 말 (기본은 소재 찾기 시작). force면 대화가 이미 있어도 보낸다 */
  startMessage?: string;
  startForce?: boolean;
  /** 시작 버튼이 경험 목록 섹션 안에 있으면 true (이 패널에는 시작 버튼을 두지 않는다) */
  startInExperiences?: boolean;
};

/** 깔때기 질문으로 학생 자신의 소재를 끌어내는 대화. scope=all이면 지원서 전체 소재를 문항별로 배분한다. */
export function CoachPanel({ scholarshipId, scope, essayIndex, turns, onTurns, experiences, carryOver, otherMaterials, onAnswer, intro, onInsertDraft, inserted = [], onInserted, startToken, startMessage = COACH_START, startForce = false, startInExperiences = false }: Props) {
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const seenToken = useRef(startToken);
  const whole = scope === "all";

  useEffect(() => {
    // 대화가 아직 없을 때(화면이 막 열렸을 때)는 움직이지 않는다. 열릴 때마다 페이지가 이 칸까지 내려가던 것을 막는다
    if (turns.length === 0 && !pending) return;
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns, pending]);

  // 경험 목록 섹션의 시작 버튼 신호 (마운트 때의 값은 신호가 아니다)
  useEffect(() => {
    if (startToken === undefined || startToken === seenToken.current) return;
    seenToken.current = startToken;
    if ((turns.length === 0 || startForce) && !pending) void send(startMessage);
  }, [startToken]);

  const send = async (message: string) => {
    const text = message.trim();
    if (!text || pending) return;
    const history = turns.slice(-40).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));
    const withQuestion: ChatTurn[] = [...turns, { role: "user", content: text }];
    setPending(true);
    setError(null);
    onTurns(withQuestion);
    setInput("");
    try {
      const res = await feedbackApi.coach({
        scholarship_id: scholarshipId,
        scope,
        essay_index: whole ? null : essayIndex,
        carry_over: whole ? null : carryOver,
        other_materials: otherMaterials?.trim() ? otherMaterials : null,
        message: text,
        history,
        experiences: experiences.trim() ? experiences : null,
      });
      onTurns([...withQuestion, { role: "assistant", content: res.answer }]);
      onAnswer(res.answer);
    } catch (e) {
      onTurns(turns);
      if (text !== COACH_START && text !== COACH_SUMMARIZE && text !== startMessage) setInput(text);
      setError(errorText(e, "답변을 받지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setPending(false);
    }
  };

  const copy = async (content: string, index: number) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedAt(index);
      window.setTimeout(() => setCopiedAt(null), 2000);
    } catch {
      setCopiedAt(null);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  // 글의 구성이 나온 뒤부터는 문단 쓰기 단계: 학생 문단에 「초안에 넣기」, 입력칸을 넓게
  const structureAt = turns.findIndex((t) => t.role === "assistant" && t.content.includes("글의 구성 제안"));
  const writingStage = !whole && structureAt >= 0;
  // 지원서 전체 대화: 코치의 마지막 말풍선 바로 아래에 「소재 배분하기」. 배분을 한 번 받았으면 「다시 배분하기」
  const canSummarize = whole && turns.some((t) => t.role === "assistant");
  const lastAnswerAt = turns.map((t) => t.role).lastIndexOf("assistant");
  const summarized = whole && turns.some((t) => t.role === "assistant" && t.content.includes("소재 배분"));

  if (turns.length === 0 && !pending) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-start gap-3 overflow-y-auto bg-sunken px-4 py-5">
        <BotBubble wide>
          <p>
          {whole
            ? "모든 문항을 함께 보며 질문에 하나씩 답해 보세요. 모은 소재를 어느 문항에 쓸지 나눠 드리고, 각 문항 탭에서 이어서 쓸 수 있어요."
            : "질문에 하나씩 답하면 문항과 평가 요소에 맞춰 넓은 질문에서 구체적인 질문으로 좁혀 가요. 마지막에 소재 메모와 글의 구성을 정리하고, 구성 단계마다 문단을 같이 써요."}
          </p>
        </BotBubble>
        {!whole && carryOver && (
          <div className="ml-10 rounded-xl border border-brand-line bg-brand-soft/50 px-3 py-2">
            <p className="flex items-center gap-1 text-xs font-bold text-brand"><ArrowRightLeft className="h-3.5 w-3.5" />전체에서 이 문항에 나눈 소재</p>
            <p className="text-wrap-ko mt-1 whitespace-pre-wrap text-[13px] leading-6 text-ink-sub">{carryOver}</p>
          </div>
        )}
        {intro && <div className="ml-10 w-[calc(100%-2.5rem)]">{intro}</div>}
        {experiences.trim() && !intro && !startInExperiences && <p className="text-xs text-ink-muted">경험 목록 {experiences.length.toLocaleString()}자를 함께 봐요. 목록은 「전체」 탭에서 고칠 수 있어요.</p>}
        {startInExperiences ? (
          <p className="text-xs text-ink-muted">경험 목록 칸 아래의 「소재 찾기 시작」을 누르면 이곳에서 대화가 시작돼요.</p>
        ) : (
          <Button className="h-8 px-3.5 text-[13px]" onClick={() => void send(COACH_START)}>
            <MessageCircleQuestion className="h-3.5 w-3.5" />
            {carryOver && !whole ? "나눈 소재로 이어서 시작" : "대화로 소재 찾기 시작"}
          </Button>
        )}
        {error && <p className="text-[13px] text-ineligible">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-sunken px-4 py-5" aria-live="polite">
        {turns.map((turn, index) =>
          turn.role === "user" ? (
            <div key={index} className="flex flex-col items-end gap-1">
              <div className="w-full"><UserBubble>{turn.content}</UserBubble></div>
              {writingStage && index > structureAt && onInsertDraft && countChars(turn.content) >= REVIEW_MIN && (
                inserted.includes(index) ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-eligible"><Check className="h-3.5 w-3.5" />초안에 넣었어요</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onInsertDraft(turn.content);
                      onInserted?.(index);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />초안에 넣기
                  </button>
                )
              )}
            </div>
          ) : (
            <div key={index} className="flex flex-col items-start gap-1.5">
              <BotBubble wide><BotMarkdown>{turn.content}</BotMarkdown></BotBubble>
              {/(소재 메모|글의 구성|소재 배분)/.test(turn.content) && (
                <ToolbarButton tone={copiedAt === index ? "done" : "default"} onClick={() => void copy(turn.content, index)} className="ml-10 h-8">
                  {copiedAt === index ? <Check /> : <Copy />}
                  {copiedAt === index ? "복사했어요" : whole ? "소재 배분 복사" : "메모·구성 복사"}
                </ToolbarButton>
              )}
              {canSummarize && index === lastAnswerAt && !pending && (
                <button
                  type="button"
                  onClick={() => void send(COACH_SUMMARIZE)}
                  className="ml-10 inline-flex h-8 items-center gap-1.5 rounded-full border border-brand-line bg-brand-soft/60 px-3 text-[13px] font-semibold text-brand transition-colors hover:bg-brand-soft"
                >
                  <LayoutList className="h-3.5 w-3.5" />
                  {summarized ? "다시 배분하기" : "지금까지 대화로 소재 배분하기"}
                </button>
              )}
              {whole && turn.content.includes("소재 배분") && (
                <span className="ml-10 text-xs text-ink-muted">각 문항 탭에 나눈 소재와 구성을 넘겨 뒀어요. 문항 탭의 「내 자료로 초안 만들기」에서 초안을 받을 수 있어요.</span>
              )}
            </div>
          ),
        )}
        {pending && (
          <BotBubble>
            <span className="flex items-center gap-2 text-ink-muted" role="status"><LoaderCircle className="h-4 w-4 animate-spin" />질문을 고르는 중…</span>
          </BotBubble>
        )}
        <div ref={bottomRef} />
      </div>
      {error && <p className="shrink-0 border-t border-slate-100 bg-white px-4 pt-2 text-[13px] text-ineligible">{error}</p>}
      <form
        className="flex shrink-0 flex-col gap-1.5 border-t border-slate-100 bg-white px-3 pb-3 pt-2.5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <div className="flex items-end gap-2 rounded-lg border border-line bg-white py-1 pl-3.5 pr-1 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-soft">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, COACH_MESSAGE_MAX))}
            onKeyDown={onKeyDown}
            rows={1}
            aria-label="답 입력"
            placeholder={
              writingStage
                ? "구성 단계의 문단을 직접 써서 보내 주세요. 「초안에 넣기」로 편집기에 옮길 수 있어요."
                : whole
                  ? "답을 적어 주세요. 다 모였으면 답 아래 「소재 배분하기」를 눌러요"
                  : "답을 적어 주세요. (정리가 필요하면 '정리해 줘')"
            }
            className="max-h-28 min-h-10 flex-1 resize-none bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-muted disabled:cursor-not-allowed"
            disabled={pending}
          />
          <button
            type="submit"
            disabled={pending || !input.trim()}
            aria-label="보내기"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand text-white hover:bg-brand-deep disabled:opacity-50"
          >
            <ArrowRight className="h-[18px] w-[18px]" />
          </button>
        </div>
        <span className="pl-1 text-[11px] leading-4 text-ink-muted">Enter 보내기 · Shift+Enter 줄바꿈 · 새로고침하면 대화가 지워져요 · 이름·연락처는 쓰지 않아도 돼요</span>
      </form>
    </div>
  );
}
