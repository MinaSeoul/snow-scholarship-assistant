import { ArrowRight, LoaderCircle, MessageCircle, RotateCcw, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { chatApi, type ChangedItem, type ChatTurn, type OverviewResponse, type Supplements } from "@/api/client";
import {
  BotAvatar,
  BotBubble,
  HISTORY_MAX,
  QUESTION_MAX,
  TURN_MAX,
  UserBubble,
  toChatError,
  useCountdown,
  type ChatError,
} from "@/components/chat/ChatParts";
import { Button } from "@/components/ui/button";
import { STATUS_LABELS, STATUS_ORDER } from "@/lib/constants";
import { describeSupplements } from "@/lib/supplements";
import { cn } from "@/lib/utils";

// 맞춤 목록·캘린더 오른쪽 아래의 동그란 버튼 → 같은 화면 위에 뜨는 목록 상담 패널 (POST /chat/overview)
// 대화·보충값은 이 컴포넌트 state에만 둠: 패널을 닫았다 열어도 남고, 새로고침하거나 다른 화면으로 가면 사라짐

type Entry = "list" | "calendar";

const SUGGESTED: Record<Entry, string[]> = {
  list: ["무엇부터 준비하면 좋을까요?", "이번 주 마감인 장학금은?", "확인 필요가 왜 이렇게 많아요?"],
  calendar: ["이번 주 마감인 장학금은?", "이번 달 일정을 정리해 줘요", "무엇부터 준비하면 좋을까요?"],
};

const SUBTITLE: Record<Entry, string> = {
  list: "내 맞춤 장학금 전체를 두고 답해요",
  calendar: "캘린더의 마감 일정을 두고 답해요",
};

function ErrorLine({ error, onRetry }: { error: ChatError; onRetry: () => void }) {
  const left = useCountdown(error.kind === "retry" ? error.retryAfter : undefined);
  if (error.kind === "notice") {
    return (
      <p className="flex items-center justify-end gap-1.5 text-xs text-ink-sub">
        <ShieldCheck className="h-3.5 w-3.5" />{error.message}
      </p>
    );
  }
  return (
    <BotBubble className="border-ineligible-line bg-ineligible-soft">
      <p className="flex items-center gap-1.5 text-ineligible">
        {error.kind === "fallback" && <TriangleAlert className="h-4 w-4 shrink-0" />}
        {error.message}
      </p>
      {error.kind === "retry" && (
        <Button size="sm" variant="outline" className="mt-3" onClick={onRetry} disabled={left > 0}>
          <RotateCcw className="h-3.5 w-3.5" />
          {left > 0 ? `${left}초 후 다시 시도` : "다시 시도"}
        </Button>
      )}
    </BotBubble>
  );
}

/** 패널 위쪽: 판정 요약 숫자 + 알려 준 값으로 바뀐 공고 (모두 서버 코드 판정 결과) */
function Summary({ counts, changed, supplements }: { counts: OverviewResponse["counts"]; changed: ChangedItem[]; supplements: Supplements | null }) {
  const given = describeSupplements(supplements);
  const parts = STATUS_ORDER.filter((s) => counts[s]).map((s) => `${STATUS_LABELS[s]} ${counts[s]}`);
  return (
    <div className="grid gap-2 border-b border-slate-100 bg-white px-4 py-3 text-xs">
      {parts.length > 0 && <p className="text-ink-sub">마감 전 내 장학금 · {parts.join(" · ")}</p>}
      {given.length > 0 && (
        <p className="rounded-lg bg-purple-50 px-2.5 py-1.5 leading-5 text-brand-deep">
          <span className="font-bold">알려 준 정보 반영</span> · {given.join(", ")} (포털 미확인)
        </p>
      )}
      {changed.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="알려 준 정보로 판정이 바뀐 장학금">
          {changed.map((c) => (
            <li key={c.scholarship_id}>
              <Link
                to={`/scholarships/${encodeURIComponent(c.scholarship_id)}`}
                title={`${c.before} → ${c.after}`}
                className="block max-w-[15rem] truncate rounded-full border border-purple-200 bg-white px-2.5 py-1 text-brand-deep hover:bg-purple-50"
              >
                {c.name} · {c.after}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ChatLauncher({ studentId, entry }: { studentId: string | null | undefined; entry: Entry }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<ChatError | null>(null);
  const [input, setInput] = useState("");
  const [supplements, setSupplements] = useState<Supplements | null>(null);
  const [counts, setCounts] = useState<OverviewResponse["counts"]>({});
  const [changed, setChanged] = useState<ChangedItem[]>([]);
  const requestSeq = useRef(0); // 늦게 온 응답(새 상담 이전 요청)을 버리는 요청 키
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [open, messages, pending, error]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!studentId) return null;

  const isSending = pending !== null && error === null;

  const send = async (raw: string) => {
    const question = raw.trim();
    if (isSending) return;
    if (!question) {
      setError({ kind: "notice", message: "질문을 입력해 주세요." });
      return;
    }
    const seq = ++requestSeq.current;
    setPending(question);
    setError(null);
    setInput("");
    const history = messages.slice(-HISTORY_MAX).map((m) => ({ role: m.role, content: m.content.slice(0, TURN_MAX) }));
    try {
      const res = await chatApi.overview({ student_id: studentId, question, history, supplements, entry });
      if (seq !== requestSeq.current) return;
      setMessages((prev) => [...prev, { role: "user", content: question }, { role: "assistant", content: res.answer }]);
      setSupplements(res.supplements ?? null);
      setCounts(res.counts);
      setChanged(res.changed);
      setPending(null);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      const chatError = toChatError(e, question);
      setError(chatError);
      if (chatError.kind === "notice") {
        setPending(null);
        setInput(question);
      }
    }
  };

  const reset = () => {
    requestSeq.current += 1;
    setMessages([]);
    setPending(null);
    setError(null);
    setInput("");
    setSupplements(null);
    setCounts({});
    setChanged([]);
  };

  const onSubmit = (e: FormEvent) => {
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
    <>
      {open && (
        <section
          role="dialog"
          aria-label="내 장학금 AI 상담"
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden border border-line bg-white shadow-2xl shadow-purple-900/15",
            "inset-0 sm:inset-auto sm:bottom-24 sm:right-6 sm:h-[min(38rem,calc(100vh-8rem))] sm:w-[26rem] sm:rounded-[18px]",
          )}
        >
          <header className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
            <BotAvatar size="md" />
            <div className="flex min-w-0 flex-col leading-tight">
              <span className="text-[15px] font-bold text-ink">내 장학금 AI 상담</span>
              <span className="text-xs text-ink-muted">{SUBTITLE[entry]}</span>
            </div>
            <button
              type="button"
              onClick={reset}
              disabled={messages.length === 0 && pending === null}
              className="ml-auto min-h-9 rounded-[10px] border border-line bg-white px-3 text-xs font-medium text-ink-sub hover:bg-sunken disabled:opacity-50"
            >
              새 상담
            </button>
            <button type="button" onClick={() => setOpen(false)} aria-label="상담 닫기" className="grid h-9 w-9 place-items-center rounded-[10px] text-ink-sub hover:bg-sunken">
              <X className="h-4 w-4" />
            </button>
          </header>

          {(Object.keys(counts).length > 0 || changed.length > 0) && <Summary counts={counts} changed={changed} supplements={supplements} />}

          <div ref={scrollRef} className="flex flex-1 flex-col gap-4 overflow-y-auto bg-sunken px-4 py-5" aria-live="polite">
            <BotBubble>
              맞춤 판정 결과를 바탕으로 어떤 장학금부터 준비하면 좋을지 같이 볼게요. 전체 평점을 알려 주시면(예: 3.8/4.3) 그 값으로 다시 계산해 드려요.
            </BotBubble>
            {messages.length === 0 && pending === null && (
              <div className="flex flex-wrap gap-2 pl-10">
                {SUGGESTED[entry].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void send(q)}
                    className="rounded-full bg-slate-100 px-3 py-[7px] text-[13px] text-ink-sub transition-colors hover:bg-purple-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) =>
              m.role === "user" ? (
                <UserBubble key={i}>{m.content}</UserBubble>
              ) : (
                <BotBubble key={i} wide>
                  <p className="whitespace-pre-wrap">{m.content}</p>
                </BotBubble>
              ),
            )}
            {pending !== null && <UserBubble>{pending}</UserBubble>}
            {isSending && (
              <BotBubble>
                <span className="flex items-center gap-2 text-ink-muted" role="status">
                  <LoaderCircle className="h-4 w-4 animate-spin" />답변을 만드는 중…
                </span>
              </BotBubble>
            )}
            {error && <ErrorLine error={error} onRetry={() => error.kind === "retry" && void send(error.question)} />}
          </div>

          <form onSubmit={onSubmit} className="flex flex-col gap-1.5 border-t border-slate-100 px-3 pb-3 pt-2.5">
            <div className="flex items-end gap-2 rounded-[14px] border border-slate-300 bg-white py-1 pl-3.5 pr-1 focus-within:border-brand">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={isSending}
                maxLength={QUESTION_MAX}
                rows={1}
                placeholder={isSending ? "답변을 만드는 중…" : "내 장학금에 대해 물어보세요"}
                aria-label="질문 입력"
                className="max-h-28 min-h-10 flex-1 resize-none bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-muted disabled:cursor-not-allowed"
              />
              <button
                type="submit"
                disabled={isSending || !input.trim()}
                aria-label="질문 보내기"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-brand text-white hover:bg-brand-deep disabled:opacity-50"
              >
                <ArrowRight className="h-[18px] w-[18px]" />
              </button>
            </div>
            <span className="pl-1 text-[11px] leading-4 text-ink-muted">
              이름·학번·연락처는 입력하지 마세요 · 판정은 프로그램이 계산하고, AI는 설명만 해요
            </span>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? "AI 상담 닫기" : "내 장학금 AI 상담 열기"}
        className={cn(
          "fixed bottom-6 right-6 z-50 grid h-14 w-14 place-items-center rounded-full bg-brand text-white shadow-lg shadow-purple-900/25 transition hover:bg-brand-deep",
          open && "max-sm:hidden",
        )}
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>
    </>
  );
}
