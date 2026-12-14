import { ArrowRight, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BotAvatar, BotBubble, BotMarkdown, UserBubble } from "@/components/chat/ChatParts";
import { errorText } from "@/pages/Prepare/writing";

type Turn = { role: "user" | "assistant"; content: string };

/**
 * 챗봇이 처음 말을 걸 때 말풍선 아래에 보이는 시작 질문. SNOWCHAT 챗봇 설정의 「시작 질문」과 같은 내용으로 맞춘다.
 * (SNOWCHAT API로 읽어 오는 방법을 확인하면 이 목록 대신 그 값을 쓴다)
 */
export const DRAFT_CHAT_STARTERS = ["더 짧게 줄여 줘", "첫 문장을 더 구체적으로", "문장을 더 자연스럽게"];
const INPUT_MAX_HEIGHT = 112; // 입력창이 늘어나는 최대 높이(px, max-h-28). 넘으면 안에서 스크롤

/**
 * 한 창 대화: 소재 찾기 코치와 이야기하고, 반영에 동의하거나 「넣어 줘」「줄여 줘」처럼 요청하면 위 「초안 쓰기」 칸의 글이 바로 바뀐다.
 * 편집기의 최신 글(직접 고친 것 포함)은 보낼 때마다 서버로 간다(onChat 안에서). 대화는 저장하지 않는다.
 * 모양은 상담 챗봇 패널(components/chat/ChatLauncher)과 같게 맞춘다: 머리(로고·제목·새 대화) · 회색 대화 칸 · 아래 입력창.
 */
export function DraftChat({ hasDraft, onChat }: { hasDraft: boolean; onChat: (message: string, history: Turn[]) => Promise<string> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const requestSeq = useRef(0); // 새 대화 이전에 보낸 요청의 늦은 응답을 버리는 키
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 입력창은 글자 수에 맞춰 늘어나고 보낸 뒤에는 한 줄로 돌아온다
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, INPUT_MAX_HEIGHT)}px`;
  }, [input]);

  useEffect(() => {
    // 대화 칸 안에서만 맨 아래로 내린다 (페이지 전체는 움직이지 않는다)
    if (turns.length === 0 && !pending) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, pending]);

  const send = async (message: string) => {
    const text = message.trim();
    if (!text || pending) return;
    const seq = ++requestSeq.current;
    const history = turns; // 이번 말 이전의 대화. 이번 말은 서버가 따로 받는다
    setTurns((t) => [...t, { role: "user", content: text }]);
    setInput("");
    setPending(true);
    try {
      const answer = await onChat(text, history);
      if (seq !== requestSeq.current) return;
      setTurns((t) => [...t, { role: "assistant", content: answer }]);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      setTurns((t) => [...t, { role: "assistant", content: errorText(e, "답을 받지 못했어요. 잠시 후 다시 시도해 주세요.") }]);
    } finally {
      if (seq === requestSeq.current) setPending(false);
    }
  };

  const reset = () => {
    requestSeq.current += 1;
    setTurns([]);
    setPending(false);
    setInput("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  return (
    <section
      aria-label="채팅으로 초안 고치기"
      className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-[0_6px_24px_rgba(56,0,75,0.06)]"
    >
      <header className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
        <BotAvatar size="md" />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="text-[15px] font-bold text-ink">채팅으로 초안 고치기</span>
          <span className="truncate text-xs text-ink-muted">고치고 싶은 점을 말하면 위 「초안 쓰기」 칸의 글이 바로 바뀌어요</span>
        </div>
        <button
          type="button"
          onClick={reset}
          disabled={turns.length === 0 && !pending}
          className="ml-auto min-h-9 shrink-0 whitespace-nowrap rounded-[10px] border border-line bg-white px-3 text-xs font-medium text-ink-sub hover:bg-purple-50 disabled:opacity-50"
        >
          새 대화
        </button>
      </header>

      <div ref={scrollRef} className="flex h-96 flex-col gap-4 overflow-y-auto bg-sunken px-4 py-5" aria-live="polite">
        <BotBubble>
          {hasDraft
            ? "초안을 보고 있어요. 더 이야기하고 싶은 경험이나 고치고 싶은 점을 말해 주세요. 경험을 더 이야기하면 초안에 반영할지 물어볼게요."
            : "초안을 먼저 만들거나 위 「초안 쓰기」 칸에 글을 쓰면 반영할 수 있어요. 쓸 경험은 지금도 같이 이야기해 볼 수 있어요."}
        </BotBubble>
        {/* 시작 질문: 첫 말풍선 아래, 챗봇 프로필 폭만큼 들여 쓴다. 하나라도 보내면 사라진다 */}
        {turns.length === 0 && !pending && (
          <div className="flex flex-wrap gap-2 pl-10">
            {DRAFT_CHAT_STARTERS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void send(q)}
                className="rounded-full bg-slate-100 px-3 py-[7px] text-[13px] text-ink-sub transition-colors hover:bg-purple-50"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? <UserBubble key={i}>{t.content}</UserBubble> : <BotBubble key={i} wide><BotMarkdown>{t.content}</BotMarkdown></BotBubble>,
        )}
        {pending && (
          <BotBubble>
            <span className="flex items-center gap-2 text-ink-muted" role="status">
              <LoaderCircle className="h-4 w-4 animate-spin" />답변을 만드는 중… (10~20초)
            </span>
          </BotBubble>
        )}
      </div>

      <form onSubmit={submit} className="flex flex-col gap-1.5 border-t border-slate-100 px-3 pb-3 pt-2.5">
        <div className="flex items-end gap-2 rounded-[14px] border border-slate-300 bg-white py-1 pl-3.5 pr-1 focus-within:border-brand">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, 500))}
            onKeyDown={onKeyDown}
            disabled={pending}
            rows={1}
            aria-label="채팅 입력"
            placeholder={pending ? "답변을 만드는 중…" : "이야기하거나 고치고 싶은 점을 말해 주세요"}
            className="text-wrap-ko max-h-28 min-h-10 flex-1 resize-none bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-muted disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={pending || !input.trim()}
            aria-label="보내기"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-brand text-white hover:bg-brand-deep disabled:opacity-50"
          >
            <ArrowRight className="h-[18px] w-[18px]" />
          </button>
        </div>
        <span className="pl-1 text-[11px] leading-4 text-ink-muted">
          Enter로 보내고, Shift+Enter로 줄을 바꿔요 · 내 자료에 없는 내용은 더하지 않아요
        </span>
      </form>
    </section>
  );
}
