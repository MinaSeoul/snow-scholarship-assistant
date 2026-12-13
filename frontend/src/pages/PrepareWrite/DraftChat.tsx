import { ArrowUp, LoaderCircle, MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BotBubble, BotMarkdown, UserBubble } from "@/components/chat/ChatParts";
import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { errorText } from "@/pages/Prepare/writing";

type Turn = { role: "user" | "assistant"; content: string };

/**
 * 챗봇이 처음 말을 걸 때 말풍선 아래에 보이는 시작 질문. SNOWCHAT 챗봇 설정의 「시작 질문」과 같은 내용으로 맞춘다.
 * (SNOWCHAT API로 읽어 오는 방법을 확인하면 이 목록 대신 그 값을 쓴다)
 */
export const DRAFT_CHAT_STARTERS = ["더 짧게 줄여 줘", "첫 문장을 더 구체적으로", "문장을 더 자연스럽게"];
const INPUT_MAX_HEIGHT = 160; // 입력창이 늘어나는 최대 높이(px). 넘으면 안에서 스크롤

/**
 * 한 창 대화: 소재 찾기 코치와 이야기하고, 반영에 동의하거나 「넣어 줘」「줄여 줘」처럼 요청하면 위 「초안 쓰기」 칸의 글이 바로 바뀐다.
 * 편집기의 최신 글(직접 고친 것 포함)은 보낼 때마다 서버로 간다(onChat 안에서). 대화는 저장하지 않는다.
 */
export function DraftChat({ hasDraft, onChat }: { hasDraft: boolean; onChat: (message: string, history: Turn[]) => Promise<string> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 입력창은 글자 수에 맞춰 늘어나고(GPT 입력창처럼) 보낸 뒤에는 한 줄로 돌아온다
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, INPUT_MAX_HEIGHT)}px`;
  }, [input]);

  useEffect(() => {
    // 대화가 아직 없을 때(화면이 막 열렸을 때)는 움직이지 않는다. 열릴 때마다 페이지가 이 칸까지 내려가던 것을 막는다
    if (turns.length === 0 && !pending) return;
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns, pending]);

  const send = async (message: string) => {
    const text = message.trim();
    if (!text || pending) return;
    const history = turns; // 이번 말 이전의 대화. 이번 말은 서버가 따로 받는다
    setTurns((t) => [...t, { role: "user", content: text }]);
    setInput("");
    setPending(true);
    try {
      const answer = await onChat(text, history);
      setTurns((t) => [...t, { role: "assistant", content: answer }]);
    } catch (e) {
      setTurns((t) => [...t, { role: "assistant", content: errorText(e, "답을 받지 못했어요. 잠시 후 다시 시도해 주세요.") }]);
    } finally {
      setPending(false);
    }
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
    <section aria-label="채팅으로 초안 고치기" className="flex flex-col gap-2.5 rounded-xl border bg-white px-4 py-5 sm:px-5">
      <h3 className={`flex items-center gap-2 ${SECTION_TITLE}`}><MessageSquareText className="h-5 w-5 text-brand" />채팅으로 초안 고치기</h3>
      <p className="text-wrap-ko text-xs leading-5 text-ink-sub">경험을 더 이야기하면 초안에 반영할지 물어봐요. 고치고 싶은 점을 말하면 위 「초안 쓰기」 칸의 글이 바로 바뀌어요. 내 자료에 없는 내용은 더하지 않아요.</p>
      <div className="flex h-96 flex-col gap-3 overflow-y-auto rounded-2xl bg-sunken px-3 py-4">
        {turns.length === 0 && !pending && (
          <div className="flex flex-col gap-2.5">
            <BotBubble wide><p>{hasDraft ? "초안을 보고 있어요. 더 이야기하고 싶은 경험이나 고치고 싶은 점을 말해 주세요." : "초안을 먼저 만들거나 위 「초안 쓰기」 칸에 글을 쓰면 반영할 수 있어요. 쓸 경험은 지금도 같이 이야기해 볼 수 있어요."}</p></BotBubble>
            {/* 시작 질문: 첫 말풍선 아래, 챗봇 프로필 폭만큼 들여 쓴다. 하나라도 보내면 사라진다 */}
            <div className="flex flex-wrap gap-2 pl-[40px]">
              {DRAFT_CHAT_STARTERS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void send(q)}
                  className="rounded-full border border-line bg-white px-3.5 py-1.5 text-left text-[13px] font-medium text-ink transition-colors hover:border-brand hover:bg-purple-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? <UserBubble key={i}>{t.content}</UserBubble> : <BotBubble key={i} wide><BotMarkdown>{t.content}</BotMarkdown></BotBubble>,
        )}
        {pending && (
          <BotBubble><p className="flex items-center gap-2 text-ink-sub"><LoaderCircle className="h-4 w-4 animate-spin" />답하고 있어요 (10~20초)</p></BotBubble>
        )}
        <div ref={bottomRef} />
      </div>
      <form
        onSubmit={submit}
        className="flex items-end gap-2 rounded-3xl border border-line bg-white py-2 pl-4 pr-2 shadow-sm transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-soft"
      >
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, 500))}
          onKeyDown={onKeyDown}
          rows={1}
          aria-label="채팅 입력"
          placeholder="이야기하거나 고치고 싶은 점을 말해 주세요"
          className="text-wrap-ko max-h-40 min-h-[2.25rem] flex-1 resize-none bg-transparent py-1.5 text-sm leading-6 text-ink outline-none placeholder:text-ink-muted"
        />
        <button
          type="submit"
          disabled={pending || !input.trim()}
          aria-label="보내기"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-white transition-colors hover:bg-brand-deep disabled:bg-slate-200 disabled:text-slate-400"
        >
          <ArrowUp className="h-[18px] w-[18px]" />
        </button>
      </form>
      <p className="text-center text-[11px] text-ink-muted">Enter로 보내고, Shift+Enter로 줄을 바꿔요</p>
    </section>
  );
}
