import { ArrowRight, LoaderCircle, MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BotBubble, UserBubble } from "@/components/chat/ChatParts";
import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { errorText } from "@/pages/Prepare/writing";

type Turn = { role: "user" | "assistant"; content: string };

const QUICK = ["더 짧게 줄여 줘", "첫 문장을 더 구체적으로", "문장을 더 자연스럽게"];

/** 초안 챗봇과 채팅으로 초안 고치기. 요청하면 아래 「초안 쓰기」 칸의 글을 고쳐서 바로 반영한다. 대화는 저장하지 않는다. */
export function DraftChat({ hasDraft, onRevise }: { hasDraft: boolean; onRevise: (request: string) => Promise<string> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 대화가 아직 없을 때(화면이 막 열렸을 때)는 움직이지 않는다. 열릴 때마다 페이지가 이 칸까지 내려가던 것을 막는다
    if (turns.length === 0 && !pending) return;
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns, pending]);

  const send = async (message: string) => {
    const text = message.trim();
    if (!text || pending) return;
    setTurns((t) => [...t, { role: "user", content: text }]);
    setInput("");
    if (!hasDraft) {
      setTurns((t) => [...t, { role: "assistant", content: "고칠 글이 아직 없어요. 위에서 초안을 만들거나, 위 「초안 쓰기」 칸에 글을 쓴 뒤 다시 말씀해 주세요." }]);
      return;
    }
    setPending(true);
    try {
      const answer = await onRevise(text);
      setTurns((t) => [...t, { role: "assistant", content: answer }]);
    } catch (e) {
      setTurns((t) => [...t, { role: "assistant", content: errorText(e, "초안을 고치지 못했어요. 잠시 후 다시 시도해 주세요.") }]);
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
      <p className="text-wrap-ko text-xs leading-5 text-ink-sub">고치고 싶은 점을 말하면 위 「초안 쓰기」 칸의 글이 바로 바뀌어요. 내 자료에 없는 내용은 더하지 않아요.</p>
      <div className="flex max-h-80 min-h-[7rem] flex-col gap-3 overflow-y-auto rounded-xl border bg-white px-3 py-3">
        {turns.length === 0 && !pending && (
          <BotBubble wide><p>어떻게 고칠까요? 예를 들어 &ldquo;둘째 문단을 더 짧게&rdquo;, &ldquo;말투를 더 차분하게&rdquo;처럼 말해 주세요.</p></BotBubble>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? <UserBubble key={i}>{t.content}</UserBubble> : <BotBubble key={i} wide><p className="whitespace-pre-wrap">{t.content}</p></BotBubble>,
        )}
        {pending && (
          <BotBubble><p className="flex items-center gap-2 text-ink-sub"><LoaderCircle className="h-4 w-4 animate-spin" />고치고 있어요 (10초 안팎)</p></BotBubble>
        )}
        <div ref={bottomRef} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={pending} onClick={() => void send(q)} className="rounded-lg border bg-white px-3 py-1 text-xs font-semibold text-ink-sub transition-colors hover:bg-purple-50 disabled:opacity-50">{q}</button>
        ))}
      </div>
      <form onSubmit={submit} className="flex items-end gap-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, 500))}
          onKeyDown={onKeyDown}
          rows={2}
          aria-label="초안 수정 요청"
          placeholder="고치고 싶은 점을 적어 주세요. (Enter로 보내기)"
          className="text-wrap-ko min-h-[3rem] flex-1 resize-none rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft"
        />
        <button type="submit" disabled={pending || !input.trim()} aria-label="보내기" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary text-white transition-colors hover:bg-brand-deep disabled:opacity-50">
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
