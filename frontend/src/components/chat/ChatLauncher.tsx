import { ArrowRight, LoaderCircle, PenLine, RotateCcw, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, chatApi, scholarshipApi, type ChatTurn, type CheckSuggestion, type OverviewResponse } from "@/api/client";
import { ChatFab } from "@/components/chat/ChatFab";
import {
  BotAvatar,
  BotBubble,
  BotMarkdown,
  HISTORY_MAX,
  QUESTION_MAX,
  TURN_MAX,
  UserBubble,
  toChatError,
  useCountdown,
  type ChatError,
} from "@/components/chat/ChatParts";
import { CheckButtons, type CheckValue } from "@/components/common/CheckButtons";
import { Button } from "@/components/ui/button";
import { STATUS_LABELS, STATUS_ORDER } from "@/lib/constants";
import { loadCounsel, saveCounsel } from "@/lib/counselHistory";
import { cn } from "@/lib/utils";

// 오른쪽 아래의 「AI에게 장학금 묻기」 버튼 → 같은 화면 위에 뜨는 AI 상담 패널
// - 맞춤 목록·캘린더: 내 장학금 전체를 두고 답하는 목록 상담 (POST /chat/overview, 챗봇 59859)
// - 장학금 상세: 그 장학금 하나의 자격 진단 (POST /chat/counsel, 챗봇 58345)
// 대화는 이 컴포넌트 state에만 둠: 패널을 닫았다 열어도 남고, 새로고침하거나 다른 화면으로 가면 사라짐

type Entry = "list" | "calendar" | "scholarship";

const SUGGESTED: Record<Entry, string[]> = {
  list: ["무엇부터 준비하면 좋을까요?", "이번 주 마감인 장학금은?", "직접 확인할 조건이 왜 이렇게 많아요?"],
  calendar: ["이번 주 마감인 장학금은?", "이번 달 일정을 정리해 줘요", "무엇부터 준비하면 좋을까요?"],
  scholarship: ["저 지원할 수 있어요?", "왜 이렇게 나와요?", "마감이 언제예요?"],
};

const SUBTITLE: Record<Exclude<Entry, "scholarship">, string> = {
  list: "내 맞춤 장학금 전체를 두고 답해요",
  calendar: "캘린더의 마감 일정을 두고 답해요",
};

/** 오른쪽 아래 떠 있는 버튼 문구: 맞춤 목록과 캘린더는 같은 상담 챗봇이라 버튼도 같다 */
const LAUNCHER = { title: "AI에게 장학금 묻기", hint: "준비할 일과 마감을 알려 줘요" };

const GREETING = {
  overview: "장학금에 관한 건 무엇이든 물어보세요. 내 맞춤 판정 결과를 보고 무엇부터 준비할지, 마감이 언제인지, 「확인 전」이 무슨 뜻인지 같은 것을 설명해 드려요.",
  scholarship: "이 장학금에 대해 물어보세요. 내 판정 결과가 왜 이렇게 나왔는지, 무엇을 더 확인하면 되는지, 마감과 서류를 설명해 드려요.",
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

/** 패널 위쪽: 판정 요약 숫자 (서버 코드 판정 결과) + 프로필에서 채울 수 있는 빈칸 */
function Summary({ counts, profileFields }: { counts: OverviewResponse["counts"]; profileFields: string[] }) {
  const parts = STATUS_ORDER.filter((s) => counts[s]).map((s) => `${STATUS_LABELS[s]} ${counts[s]}`);
  return (
    <div className="grid gap-2 border-b border-slate-100 bg-white px-4 py-3 text-xs">
      {parts.length > 0 && <p className="text-ink-sub">마감 전 내 장학금 · {parts.join(" · ")}</p>}
      {profileFields.length > 0 && (
        <Link
          to="/profile"
          className="flex items-start gap-1.5 rounded-lg bg-purple-50 px-2.5 py-1.5 leading-5 text-brand-deep hover:underline"
        >
          <PenLine className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <span className="font-bold">{profileFields.join(", ")}</span> 정보를 프로필에 입력하면 판정에 반영돼요
          </span>
        </Link>
      )}
    </div>
  );
}

type CheckState = { value: CheckValue | null; busy: boolean; label?: string; error?: string };

/** 챗봇 답 아래의 확인 버튼 카드: 학생이 원문을 보고 고르면 서버 판정에 반영된다 (PUT /judge/checks) */
function SuggestionCard({ suggestion, state, onChoose }: {
  suggestion: CheckSuggestion;
  state?: CheckState;
  onChoose: (value: CheckValue | null) => void;
}) {
  return (
    <div className="ml-10 grid gap-2 rounded-xl border border-purple-200 bg-white px-3.5 py-3 text-sm">
      <div className="min-w-0">
        <Link to={`/scholarships/${encodeURIComponent(suggestion.scholarship_id)}`} className="text-xs font-semibold text-brand-deep hover:underline">
          {suggestion.name}
        </Link>
        <p className="text-wrap-ko mt-0.5 font-bold leading-6 text-ink">
          {suggestion.type === "exclude" && <span className="mr-1.5 text-xs font-semibold text-slate-500">제외 조건</span>}
          {suggestion.text.replace(/^제외 대상: /, "")}
        </p>
      </div>
      {!state?.value && <p className="text-xs text-ink-muted">공고 원문을 확인한 뒤 골라 주세요. 고른 결과가 판정에 반영돼요.</p>}
      <CheckButtons kind={suggestion.type} value={state?.value ?? null} busy={state?.busy} onChoose={onChoose} />
      {state?.label && <p className="text-xs font-semibold text-ink-sub">지금 판정: {state.label}</p>}
      {state?.error && <p role="alert" className="text-xs font-semibold text-ineligible">{state.error}</p>}
    </div>
  );
}

export function ChatLauncher({ studentId, entry, scholarship, open: openProp, onOpenChange, onJudgeChanged, showButton = true, docked = false }: {
  studentId: string | null | undefined;
  entry: Entry;
  /** entry가 "scholarship"일 때 상담할 장학금 */
  scholarship?: { id: string; name: string };
  /** 바깥(예: 상세 화면의 「AI 자격 진단」 버튼)에서 열고 닫을 때 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 확인 버튼으로 판정이 바뀌면 부르는 함수 (목록·캘린더를 다시 불러온다) */
  onJudgeChanged?: () => void;
  /** 오른쪽 아래 떠 있는 버튼 (상세 화면은 요약 카드의 버튼으로 열어서 숨김) */
  showButton?: boolean;
  /** 데스크톱(lg)에서 떠 있는 창 대신 부모 칸을 채운다 (상세 화면 오른쪽 칸). 좁은 화면은 그대로 전체 화면 */
  docked?: boolean;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(open) : next;
    setOpenState(value);
    onOpenChange?.(value);
  };
  const counsel = entry === "scholarship" && scholarship ? scholarship : null;
  // 공고 상세 상담은 대화를 이 브라우저에 남긴다(학생·공고가 바뀌면 부모가 key로 새로 만든다). 목록·캘린더 상담은 남기지 않는다
  const [messages, setMessages] = useState<ChatTurn[]>(() => (counsel && studentId ? loadCounsel(studentId, counsel.id) : []));
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<ChatError | null>(null);
  const [input, setInput] = useState("");
  const [counts, setCounts] = useState<OverviewResponse["counts"]>({});
  const [profileFields, setProfileFields] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<Record<number, CheckSuggestion[]>>({}); // 답 번호 → 확인 버튼
  const [checks, setChecks] = useState<Record<string, CheckState>>({}); // "공고ID|문구" → 버튼 상태
  const requestSeq = useRef(0); // 늦게 온 응답(새 상담 이전 요청)을 버리는 요청 키
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const counselId = counsel?.id;
  useEffect(() => {
    if (counselId && studentId) saveCounsel(studentId, counselId, messages); // 비어 있으면(새 상담) 저장본도 지운다
  }, [messages, counselId, studentId]);

  useEffect(() => {
    if (open) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [open, messages, pending, error]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpenState(false);
      onOpenChange?.(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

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
      if (counsel) {
        const res = await chatApi.counsel({ student_id: studentId, scholarship_id: counsel.id, question, history });
        if (seq !== requestSeq.current) return;
        setMessages((prev) => [...prev, { role: "user", content: question }, { role: "assistant", content: res.answer }]);
        setPending(null);
        return;
      }
      const res = await chatApi.overview({ student_id: studentId, question, history, entry: entry === "calendar" ? "calendar" : "list" });
      if (seq !== requestSeq.current) return;
      setMessages((prev) => {
        const found = res.check_suggestions ?? [];
        if (found.length > 0) setSuggestions((old) => ({ ...old, [prev.length + 1]: found }));
        return [...prev, { role: "user", content: question }, { role: "assistant", content: res.answer }];
      });
      setCounts(res.counts);
      setProfileFields(res.profile_fields ?? []);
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
    setCounts({});
    setProfileFields([]);
    setSuggestions({});
    setChecks({});
  };

  const choose = async (suggestion: CheckSuggestion, value: CheckValue | null) => {
    const id = `${suggestion.scholarship_id}|${suggestion.text}`;
    setChecks((old) => ({ ...old, [id]: { ...old[id], value: old[id]?.value ?? null, busy: true, error: undefined } }));
    try {
      // 한 문장에서 나온 조건이 둘 이상이면 같이 확인한다
      let label: string | undefined;
      for (const key of suggestion.keys) {
        label = (await scholarshipApi.setCheck(studentId, suggestion.scholarship_id, key, value)).label;
      }
      setChecks((old) => ({ ...old, [id]: { value, busy: false, label } }));
      onJudgeChanged?.();
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "확인 결과를 저장하지 못했어요. 다시 시도해 주세요.";
      setChecks((old) => ({ ...old, [id]: { ...old[id], value: old[id]?.value ?? null, busy: false, error: message } }));
    }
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
          aria-label={counsel ? "AI 자격 진단" : "내 장학금 AI 상담"}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden border border-line bg-white shadow-2xl shadow-purple-900/15",
            docked
              ? "inset-0 lg:static lg:z-auto lg:min-h-0 lg:flex-1 lg:rounded-2xl lg:shadow-[0_6px_24px_rgba(56,0,75,0.06)]"
              : "inset-0 sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(40rem,calc(100vh-3rem))] sm:w-[28rem] sm:rounded-[18px]",
          )}
        >
          <header className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
            <BotAvatar size="md" />
            <div className="flex min-w-0 flex-col leading-tight">
              <span className="text-[15px] font-bold text-ink">{counsel ? "AI 자격 진단" : "내 장학금 AI 상담"}</span>
              <span className="truncate text-xs text-ink-muted">{counsel ? counsel.name : SUBTITLE[entry as Exclude<Entry, "scholarship">]}</span>
            </div>
            <button
              type="button"
              onClick={reset}
              disabled={messages.length === 0 && pending === null}
              className="ml-auto min-h-9 shrink-0 whitespace-nowrap rounded-[10px] border border-line bg-white px-3 text-xs font-medium text-ink-sub hover:bg-purple-50 disabled:opacity-50"
            >
              새 상담
            </button>
            <button type="button" onClick={() => setOpen(false)} aria-label="상담 닫기" className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-ink-sub hover:bg-purple-50">
              <X className="h-4 w-4" />
            </button>
          </header>

          {Object.keys(counts).length > 0 && <Summary counts={counts} profileFields={profileFields} />}

          <div ref={scrollRef} className="flex flex-1 flex-col gap-4 overflow-y-auto bg-sunken px-4 py-5" aria-live="polite">
            <BotBubble>{counsel ? GREETING.scholarship : GREETING.overview}</BotBubble>
            {messages.length === 0 && pending === null && (
              <div className="flex flex-wrap gap-2 pl-10">
                {SUGGESTED[entry].map((q) => (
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
            {messages.map((m, i) =>
              m.role === "user" ? (
                <UserBubble key={i}>{m.content}</UserBubble>
              ) : (
                <div key={i} className="grid gap-2">
                  <BotBubble wide>
                    <BotMarkdown>{m.content}</BotMarkdown>
                  </BotBubble>
                  {(suggestions[i] ?? []).map((sg) => (
                    <SuggestionCard
                      key={`${sg.scholarship_id}|${sg.text}`}
                      suggestion={sg}
                      state={checks[`${sg.scholarship_id}|${sg.text}`]}
                      onChoose={(value) => void choose(sg, value)}
                    />
                  ))}
                </div>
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
                placeholder={isSending ? "답변을 만드는 중…" : counsel ? "이 장학금에 대해 물어보세요" : "내 장학금에 대해 물어보세요"}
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

      {showButton && <ChatFab title={LAUNCHER.title} hint={LAUNCHER.hint} chatting={messages.length > 0} open={open} onOpen={() => setOpen(true)} />}
    </>
  );
}
