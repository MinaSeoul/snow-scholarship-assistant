import { ArrowRight, CheckCircle2, CircleAlert, CircleMinus, CircleX, LoaderCircle, RotateCcw, ShieldCheck, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, chatApi, scholarshipApi, type ChatTurn, type ConditionReason, type JudgeResult, type Supplements } from "@/api/client";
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
import { describeSupplements } from "@/lib/supplements";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProfileSections } from "@/components/common/profile/ProfileSections";
import { Button } from "@/components/ui/button";
import { CheckItemsBadge } from "@/components/common/CheckItemsBadge";
import { AutoClearedBadge } from "@/components/common/AutoClearedBadge";
import { useStudent } from "@/hooks/useStudent";
import type { ScholarshipStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

// 레이아웃·간격은 Claude Design 시안(2_자격진단.html), 색은 DESIGN.md 보라 팔레트(src/lib/palette.ts)

const SUGGESTED_QUESTIONS = ["저 지원할 수 있어요?", "왜 이렇게 나와요?", "마감이 언제예요?"];

const RESULT_STYLES = {
  met: { label: "충족", icon: CheckCircle2, color: "text-eligible", chip: "bg-eligible-soft text-eligible" },
  unmet: { label: "미충족", icon: CircleX, color: "text-ineligible", chip: "bg-ineligible-soft text-ineligible" },
  missing: { label: "정보 필요", icon: CircleAlert, color: "text-check", chip: "bg-check-soft text-check" },
  manual: { label: "직접 확인", icon: CircleAlert, color: "text-check", chip: "bg-check-soft text-check" },
} as const;

const WAIVED_STYLE = { label: "판정 제외", icon: CircleMinus, color: "text-ink-muted", chip: "bg-slate-100 text-ink-muted" } as const;

/** 왼쪽 카드의 조건 한 줄: 조건 이름 · (우대/제외) · 판정 결과 */
function ConditionItem({ condition }: { condition: ConditionReason }) {
  const style = condition.waived ? WAIVED_STYLE : RESULT_STYLES[condition.result];
  const Icon = style.icon;
  return (
    <li className="flex items-center gap-2 py-2.5 text-[13px]">
      <Icon className={cn("h-4 w-4 shrink-0", style.color)} />
      <span className="text-wrap-ko min-w-0 flex-1 text-ink">
        {condition.label}
        {condition.type === "preferred" && <span className="ml-1 text-xs text-ink-muted">· 우대</span>}
        {condition.type === "exclude" && <span className="ml-1 text-xs text-ink-muted">· 제외 조건</span>}
        {condition.waived && <span className="ml-1 text-xs text-ink-muted">· 택일, 이 조건 결과 {RESULT_STYLES[condition.result].label}</span>}
      </span>
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", style.chip)}>{style.label}</span>
    </li>
  );
}

function ErrorNotice({ error, judge, onRetry }: { error: ChatError; judge: JudgeResult; onRetry: () => void }) {
  const left = useCountdown(error.kind === "retry" ? error.retryAfter : undefined);

  if (error.kind === "fallback") {
    const reasons = (judge.reasons ?? []).filter((r) => r.type !== "preferred");
    return (
      <BotBubble wide className="border-ineligible-line bg-ineligible-soft">
        <p className="flex items-center gap-1.5 font-bold text-ineligible"><TriangleAlert className="h-4 w-4" />{error.message}</p>
        <p className="mt-3 text-xs font-bold text-ink-muted">판정 코드가 계산한 조건별 설명</p>
        <ul className="mt-1 grid gap-1">
          {reasons.map((r, index) => (
            <li key={`${r.field}-${r.label}-${index}`}><span className="font-semibold">{r.label}</span> · {r.message}</li>
          ))}
        </ul>
      </BotBubble>
    );
  }

  if (error.kind === "notice") {
    return (
      <p className="flex items-center justify-end gap-1.5 text-xs text-ink-sub">
        <ShieldCheck className="h-3.5 w-3.5" />{error.message}
      </p>
    );
  }

  return (
    <BotBubble className="border-ineligible-line bg-ineligible-soft">
      <p className="text-ineligible">{error.message}</p>
      <Button size="sm" variant="outline" className="mt-3" onClick={onRetry} disabled={left > 0}>
        <RotateCcw className="h-3.5 w-3.5" />
        {left > 0 ? `${left}초 후 다시 시도` : "다시 시도"}
      </Button>
    </BotBubble>
  );
}

function ChatRoom({ studentId, scholarshipId }: { studentId: string; scholarshipId: string }) {
  const navigate = useNavigate();
  const { student } = useStudent();
  const [judge, setJudge] = useState<JudgeResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 대화 기록은 이 화면의 state에만 둠 (localStorage 저장 금지: 개인정보 원칙)
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null); // 보내는 중이거나 실패한 질문
  const [error, setError] = useState<ChatError | null>(null);
  const [input, setInput] = useState("");
  // 학생이 알려 준 값(전체 평점). 서버는 저장하지 않으므로 응답에서 받아 다음 요청에 그대로 보냄
  const [supplements, setSupplements] = useState<Supplements | null>(null);
  const requestSeq = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadJudge = useCallback(async () => {
    setLoadError(null);
    try {
      setJudge(await scholarshipApi.judge(studentId, scholarshipId));
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "장학금 정보를 불러오지 못했어요.");
    }
  }, [studentId, scholarshipId]);

  useEffect(() => {
    void loadJudge();
  }, [loadJudge]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, pending, error]);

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
      const res = await chatApi.counsel({ student_id: studentId, scholarship_id: scholarshipId, question, history, supplements });
      if (seq !== requestSeq.current) return; // 새 상담을 시작했으면 늦게 온 답은 버림
      setSupplements(res.supplements ?? null);
      if (describeSupplements(res.supplements).length > 0) {
        // 알려 준 값으로 다시 판정한 결과로 왼쪽 카드를 바꿈 (판정은 여전히 코드)
        const reasons = res.reasons ?? [];
        const counted = reasons.filter((r) => !r.waived);
        setJudge((prev) => prev && {
          ...prev,
          status: res.status,
          label: res.label,
          missing_fields: res.missing_fields,
          reasons,
          summary: { ...prev.summary, met: counted.filter((r) => r.result === "met").length },
        });
      }
      setMessages((prev) => [...prev, { role: "user", content: question }, { role: "assistant", content: res.answer }]);
      setPending(null);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      const chatError = toChatError(e, question);
      setError(chatError);
      if (chatError.kind === "notice") {
        // 같은 질문은 다시 보내도 거부되니 입력창으로 돌려 표현을 바꾸게 함
        setPending(null);
        setInput(question);
      }
    }
  };

  const resetChat = () => {
    requestSeq.current += 1;
    setMessages([]);
    setSupplements(null);
    void loadJudge(); // 알려 준 값 반영 전 판정으로 되돌림
    setPending(null);
    setError(null);
    setInput("");
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // 한글 조합 중 Enter는 무시해야 마지막 글자가 두 번 보내지지 않음
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  if (loadError) {
    return (
      <EmptyState
        title="장학금 정보를 불러오지 못했어요"
        description={loadError}
        actionLabel="리스트로 가기"
        onAction={() => navigate("/scholarships")}
      />
    );
  }
  if (!judge) return <Loading label="판정 결과를 불러오고 있어요." />;

  const name = judge.scholarship_name ?? judge.scholarship_id;
  const status = judge.status as ScholarshipStatus;
  const lastAnswerIndex = messages.length - 1;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
      <aside className="order-2 grid gap-3 lg:order-1">
        <section className="rounded-2xl border border-line bg-white px-5 py-[18px]">
          <p className="text-xs text-ink-muted">상담 중인 장학금</p>
          <h2 className="text-wrap-ko mt-1 text-[17px] font-bold leading-snug text-ink">{name}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <StatusBadge status={status} />
            {status === "needs_check" && judge.summary.auto_cleared && <AutoClearedBadge />}
            {status === "needs_check" && <CheckItemsBadge count={judge.summary.to_check} />}
            <span className="text-xs text-ink-muted">
              {judge.summary.total - judge.summary.waived}개 조건 중 {judge.summary.met}개 충족
              {judge.summary.waived > 0 && ` · ${judge.summary.waived}개 판정 제외(택일)`}
            </span>
          </div>
          {describeSupplements(supplements).length > 0 && (
            <p className="mt-3 rounded-lg bg-purple-50 px-3 py-2 text-xs leading-5 text-brand-deep">
              <span className="font-bold">알려 준 정보 반영</span> · {describeSupplements(supplements).join(", ")} (포털 미확인, 지원 전에 성적을 확인해 주세요)
            </p>
          )}
          {/* 판정은 코드(왼쪽), 설명은 AI(오른쪽). 원문 인용은 상세 화면에만 둠 */}
          <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
            {(judge.reasons ?? []).map((condition, index) => (
              <ConditionItem key={`${condition.field}-${condition.label}-${index}`} condition={condition} />
            ))}
          </ul>
        </section>
        {student && (
          <>
            <ProfileSections student={student} variant="compact" />
            <p className="px-1 text-xs leading-5 text-ink-muted">
              연동 정보는 저장하지 않고, 상담할 때마다 다시 조회해 판정해요.
            </p>
          </>
        )}
      </aside>

      <section className="order-1 flex h-[calc(100vh-12rem)] min-h-[560px] flex-col lg:order-2 overflow-hidden rounded-[18px] border border-line bg-white">
        <header className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-[22px] py-4">
          <BotAvatar size="md" />
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="text-[15px] font-bold text-ink">SSA 장학 상담</span>
            <span className="text-xs text-ink-muted">공고 원문 근거와 함께 답해요</span>
          </div>
          <button
            type="button"
            onClick={resetChat}
            disabled={messages.length === 0 && pending === null}
            className="ml-auto min-h-10 rounded-[10px] border border-line bg-white px-3.5 text-[13px] font-medium text-ink-sub hover:bg-sunken disabled:opacity-50"
          >
            새 상담
          </button>
        </header>

        <div ref={scrollRef} className="flex flex-1 flex-col gap-[18px] overflow-y-auto bg-sunken px-[22px] py-6" aria-live="polite">
          <BotBubble>
            {name} 판정 결과와 포털 학사정보를 불러왔어요. 궁금한 점을 편하게 물어봐 주세요.
          </BotBubble>

          {messages.length === 0 && pending === null && (
            <div className="flex flex-wrap gap-2 pl-10">
              {SUGGESTED_QUESTIONS.map((q) => (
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
              <BotBubble key={i}>
                <p className="whitespace-pre-wrap">{m.content}</p>
                {i === lastAnswerIndex && pending === null && (
                  <p className="mt-3 text-xs text-ink-muted">조건 비교와 D-day는 판정·계산 코드가 산출했고, AI는 결과를 설명만 해요.</p>
                )}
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
          {error && <ErrorNotice error={error} judge={judge} onRetry={() => error.kind === "retry" && void send(error.question)} />}
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-2 border-t border-slate-100 px-[18px] pb-4 pt-3.5">
          <div className="flex items-end gap-2 rounded-[14px] border border-slate-300 bg-white py-1.5 pl-4 pr-1.5 focus-within:border-brand">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={isSending}
              maxLength={QUESTION_MAX}
              rows={1}
              placeholder={isSending ? "답변을 만드는 중…" : "궁금한 점을 이어서 물어보세요"}
              aria-label="질문 입력"
              className="max-h-32 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-sm text-ink outline-none placeholder:text-ink-muted disabled:cursor-not-allowed"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="질문 보내기"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-brand text-white hover:bg-brand-deep disabled:opacity-50"
            >
              <ArrowRight className="h-[18px] w-[18px]" />
            </button>
          </div>
          <span className="pl-1 text-xs text-ink-muted">
            이름·학번·연락처는 입력하지 마세요 · 판정은 프로그램이 공고 조건으로 계산하고, AI는 설명만 해요
          </span>
        </form>
      </section>
    </div>
  );
}

export default function ChatPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const scholarshipId = searchParams.get("scholarship_id");

  return (
    <Layout>
      <PageTitle
        eyebrow="AI CHECK"
        title="AI 자격 진단"
        description="판정 결과가 왜 이렇게 나왔는지 물어보세요. 자격 판정은 AI가 아닌 고정된 판정 코드가 해요."
        back={scholarshipId ? { to: `/scholarships/${encodeURIComponent(scholarshipId)}`, label: "결과 상세로" } : undefined}
      />
      {!scholarshipId || !studentId ? (
        <EmptyState
          title="상담할 장학금을 먼저 골라 주세요"
          description="리스트에서 장학금을 고른 뒤 결과 상세의 'AI에게 자세히 묻기'로 질문해 주세요."
          actionLabel="맞춤 리스트로 가기"
          onAction={() => navigate("/scholarships")}
        />
      ) : (
        // 학생이나 공고가 바뀌면 대화 기록을 새로 시작
        <ChatRoom key={`${studentId}:${scholarshipId}`} studentId={studentId} scholarshipId={scholarshipId} />
      )}
    </Layout>
  );
}
