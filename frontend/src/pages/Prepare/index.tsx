import { ArrowLeft, Check, CheckCircle2, ClipboardCopy, ClipboardList, Clock, ExternalLink, FileText, Info, LoaderCircle, MessageCircleQuestion, PenLine, Send, ShieldCheck, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ApiError,
  feedbackApi,
  scholarshipApi,
  scholarshipFileUrl,
  type ChatTurn,
  type CriterionFeedback,
  type DdayResult,
  type DocumentItem,
  type DocumentsResult,
  type ReviewResponse,
  type ScholarshipDetail,
  type ScholarshipListItem,
} from "@/api/client";
import { DdayBadge } from "@/components/common/DdayBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { formatDeadline, formatMonthDay, isPlaceholderDocument, safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";

// 화면 구성은 Claude Design 시안(docs/design/4_prepare.html): 왼쪽 서류 체크리스트, 오른쪽 지원서 피드백

const METHOD_LABELS = { online: "온라인 접수", email: "이메일 접수", visit: "방문 접수", foundation_site: "재단 홈페이지 접수" } as const;

/* ---------- 서류 체크 상태: 이 브라우저에만 저장 (서버로 보내지 않음) ---------- */

function useCheckedDocuments(studentId: string, scholarshipId: string) {
  const key = `ssa.prepare.${studentId}.${scholarshipId}`;
  const [checked, setChecked] = useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem(key) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const toggle = (name: string) =>
    setChecked((prev) => {
      const next = prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name];
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // 저장이 막힌 브라우저에서는 화면에서만 체크
      }
      return next;
    });
  return { checked, toggle };
}

/** 발급 시작일이 빠른 순, 날짜가 없으면 뒤로. 같은 날이면 필수 먼저 */
function sortDocuments(items: DocumentItem[]): DocumentItem[] {
  return [...items].sort((a, b) => {
    if (a.start_by && b.start_by) return a.start_by.localeCompare(b.start_by) || Number(b.required) - Number(a.required);
    if (a.start_by) return -1;
    if (b.start_by) return 1;
    return Number(b.required) - Number(a.required);
  });
}

function docKey(item: DocumentItem, index: number) {
  return `${item.name}#${index}`;
}

/* ---------- 왼쪽: 서류 체크리스트 ---------- */

function DocumentStep({ item, done, first, onToggle }: { item: DocumentItem; done: boolean; first: boolean; onToggle: () => void }) {
  const url = safeUrl(item.issuer?.url);
  const kindLabel = item.kind === "self" ? "직접 준비" : item.kind === "issuer" ? `${item.issuer?.where ?? ""} 발급`.trim() : "발급처 확인 필요";
  return (
    <li
      className={cn(
        "flex items-start gap-2.5 rounded-2xl border p-3.5 sm:gap-3.5 sm:p-4",
        done ? "border-line bg-sunken" : first ? "border-[1.5px] border-brand-light bg-brand-soft" : "border-line bg-white",
      )}
    >
      <div className="w-14 shrink-0 pt-0.5 text-center sm:w-[74px]">
        {done ? (
          <CheckCircle2 className="mx-auto h-7 w-7 text-eligible-solid" />
        ) : item.start_by ? (
          <>
            {first && <p className="text-xs font-bold text-brand">가장 먼저</p>}
            <p className="font-display text-[17px] font-bold tabular-nums text-ink">{formatMonthDay(item.start_by).slice(0, 5).replace("/", ".")}</p>
            <p className="text-xs text-ink-muted">({formatMonthDay(item.start_by).slice(6, 7)})까지</p>
          </>
        ) : (
          <p className="pt-1 text-xs text-ink-muted">{item.kind === "self" ? "마감 전까지" : "기한 계산 안 됨"}</p>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("text-wrap-ko font-bold", done ? "text-ink-sub line-through" : "text-ink")}>{item.name}</span>
          <span className={cn("rounded-md px-2 py-0.5 text-xs", item.required ? "bg-brand-soft font-bold text-brand" : "bg-slate-100 text-ink-sub")}>{item.required ? "필수" : "선택"}</span>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-ink-sub">{kindLabel}</span>
        </div>
        {item.kind === "issuer" && item.issuer && (
          <p className="text-wrap-ko text-[13px] text-ink-sub">
            {item.issuer.how || "발급 방법은 발급처에서 확인"} · {item.issuer.lead_days > 0 ? `약 ${item.issuer.lead_days}영업일` : "즉시 발급"}
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-0.5 font-semibold text-brand hover:underline">
                발급처 열기 <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </p>
        )}
        {item.kind === "self" && <p className="text-[13px] text-ink-sub">직접 작성하는 서류예요.</p>}
        {item.kind === "unknown_issuer" && <p className="text-[13px] text-ink-sub">발급처 정보를 준비 중이에요. 공고 원문에서 발급 방법을 확인해 주세요.</p>}
        {!done && item.late && (
          <p className="mt-1 flex items-start gap-1.5 text-[13px] font-semibold text-ineligible">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />발급 기간이 남은 기간보다 길어요. 지금 바로 신청해 주세요.
          </p>
        )}
        {!done && !item.late && item.days_until_start != null && (
          <p className="text-[13px] font-medium text-brand">
            {item.days_until_start === 0 ? "오늘 발급을 시작해야 마감에 맞출 수 있어요." : `발급 시작까지 ${item.days_until_start}일 남았어요.`}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={onToggle}
        aria-pressed={done}
        className={cn(
          "min-h-9 shrink-0 rounded-full border px-3 text-xs font-bold transition-colors",
          done ? "border-eligible-line bg-eligible-soft text-eligible" : "border-slate-300 bg-white text-ink-sub hover:border-brand hover:text-brand",
        )}
      >
        {done ? "완료" : "할 일"}
      </button>
    </li>
  );
}

function ChecklistSection({ documents, failed, studentId, scholarship }: { documents: DocumentsResult | null; failed: boolean; studentId: string; scholarship: ScholarshipDetail }) {
  const { checked, toggle } = useCheckedDocuments(studentId, scholarship.id);
  const items = useMemo(() => sortDocuments((documents?.documents ?? []).filter((d) => !isPlaceholderDocument(d.name))), [documents]);
  const doneCount = items.filter((item, i) => checked.includes(docKey(item, i))).length;
  const firstOpen = items.findIndex((item, i) => !checked.includes(docKey(item, i)) && item.start_by);
  const percent = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const app = scholarship.application;
  const submitUrl = safeUrl(app?.submit_url);
  const basisName = documents?.basis === "school" ? "교내" : documents?.basis === "foundation" ? "재단" : null;

  return (
    <section aria-label="서류 체크리스트와 준비 일정" className="surface flex min-w-0 flex-col gap-[18px] rounded-[18px] p-6">
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">서류 체크리스트</h2>
          {items.length > 0 && (
            <span className="text-sm text-ink-sub">
              <strong className="tabular-nums text-ink">{doneCount} / {items.length}</strong> 완료
            </span>
          )}
        </div>
        {items.length > 0 && (
          <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="서류 준비 진행률" className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand-light transition-all" style={{ width: `${percent}%` }} />
          </div>
        )}
        <p className="text-[13px] text-ink-sub">
          {documents?.closed
            ? "마감이 지나 준비 일정은 계산하지 않았어요."
            : basisName && documents?.basis_deadline
              ? <>발급 소요 기간을 반영해 {basisName} 마감({formatDeadline(documents.basis_deadline)})에서 <strong className="text-ink">거꾸로 계산한 발급 시작일</strong>이에요. 주말·공휴일은 빼고 영업일로 계산했어요.</>
              : "마감일 정보가 없어 준비 일정은 계산하지 않았어요."}
        </p>
      </div>

      {failed || !documents ? (
        <p className="flex items-start gap-2 rounded-xl bg-sunken p-4 text-sm text-ink-sub"><FileText className="h-5 w-5 shrink-0 text-slate-400" />제출 서류 정보를 불러오지 못했어요. 공고 원문에서 직접 확인해 주세요.</p>
      ) : items.length === 0 ? (
        <p className="flex items-start gap-2 rounded-xl bg-sunken p-4 text-sm text-ink-sub"><FileText className="h-5 w-5 shrink-0 text-slate-400" />이 공고에는 따로 낼 서류가 없거나 서류 정보가 아직 없어요. 공고 원문에서 확인해 주세요.</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {items.map((item, i) => (
            <DocumentStep key={docKey(item, i)} item={item} done={checked.includes(docKey(item, i))} first={i === firstOpen} onToggle={() => toggle(docKey(item, i))} />
          ))}
        </ol>
      )}

      <div className="flex flex-col gap-2 rounded-2xl border border-brand-line bg-brand-soft px-[18px] py-4">
        <p className="text-sm font-bold text-ink">제출 방법</p>
        <p className="text-[13px] text-ink-sub">
          {app?.method ? METHOD_LABELS[app.method] : "공고 원문에서 제출 방법을 확인해 주세요."}
          {submitUrl && (
            <a href={submitUrl} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-0.5 font-semibold text-brand hover:underline">
              접수처 열기 <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </p>
        {(app?.writing_rules ?? []).length > 0 && (
          <details className="text-[13px] text-ink-sub">
            <summary className="cursor-pointer font-semibold text-brand">작성·제출 규칙 {app?.writing_rules?.length}개 보기</summary>
            <ul className="text-wrap-ko mt-2 list-disc space-y-1 pl-5">
              {app?.writing_rules?.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
          </details>
        )}
        {(app?.forms ?? []).length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-2">
            {app?.forms?.map((form, index) => {
              const href = safeUrl(form.download_url) ?? (form.raw_file ? scholarshipFileUrl(scholarship.id, form.raw_file, null, true) : null);
              return href ? (
                <li key={`${form.name}-${index}`}>
                  <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-full border border-brand-line bg-white px-3 text-xs font-semibold text-brand hover:bg-brand-soft">
                    <FileText className="h-3.5 w-3.5" />{form.name}
                  </a>
                </li>
              ) : null;
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ---------- 오른쪽: 지원서 피드백 (소재 찾기 대화 + 초안 점검) ---------- */

/** 피드백 기준 평가 요소. 서버(backend/app/snowchat/messages.py evaluation_criteria)와 같은 규칙:
 *  배점 있는 evaluation → evaluation_points → 배점 없는 evaluation(전형 단계) */
function feedbackCriteria(s: ScholarshipDetail) {
  const evaluation = s.application?.evaluation ?? [];
  if (evaluation.some((e) => e.weight != null)) {
    return evaluation.map((e) => ({ label: e.item, weight: e.weight != null ? `${Math.round(e.weight * 100)}%` : null }));
  }
  const points = s.evaluation_points ?? [];
  if (points.length > 0) return points.map((point) => ({ label: point, weight: null }));
  return evaluation.map((e) => ({ label: e.item, weight: null }));
}

/** 초안 칸의 글자 수 표시용 최대 글자 수 ("이상"·"내외"는 최대가 아니라서 빼요. 정확한 판정은 서버가 해요) */
function parseMaxChars(limit: string | null | undefined): number | null {
  if (!limit || /이상|내외|초과/.test(limit)) return null;
  const digits = limit.replace(/,/g, "").match(/(\d+)\s*자/);
  return digits ? Number(digits[1]) : null;
}

const REVIEW_MIN = 30; // 서버 /feedback/review 최소 글자 수
const DRAFT_MAX = 6000; // 서버 ReviewRequest.draft 최대 길이
const COACH_START = "소재 찾기를 시작할게요.";
const EXPERIENCES_MAX = 4000; // 서버 CoachRequest.experiences 최대 길이
const COACH_MESSAGE_MAX = 3000; // 서버 CoachRequest.message 최대 길이 (문단 쓰기 단계의 문단 포함)

type TotalLimit = { doc: string; text: string; source: string; min: number | null; max: number | null; unit: "chars" | "bytes" };

/** 작성 규칙에서 자기소개서·학업계획서 "전체" 분량을 찾는다 (예: "자기소개서: 총 1,500자 이상, 10pt …").
 *  문항별 분량(essays[].limit)과 별개로, 여러 문항을 합친 길이에 대한 규칙이다. 판정 기준은 서버 text_count.parse_limit과 같다. */
function findTotalLimit(rules: string[] | null | undefined): TotalLimit | null {
  for (const rule of rules ?? []) {
    const docMatch = rule.match(/자기\s?소개서|학업\s?계획서|지원서/);
    if (!docMatch) continue;
    const doc = docMatch[0].replace(/\s/g, "");
    const m = rule.match(/(총|전체|최대|최소)?\s*(\d[\d,]*)\s*(자(?!기)|bytes?|바이트)\s*(이내|이하|이상|내외|미만|초과)?/i);
    if (!m) continue;
    const n = Number(m[2].replace(/,/g, ""));
    const unit = m[3] === "자" ? "chars" : "bytes";
    const suffix = m[4] ?? "";
    if (suffix === "내외") return { doc, text: m[0].trim(), source: rule, min: null, max: null, unit };
    const isMin = m[1] === "최소" || suffix === "이상" || suffix === "초과";
    return {
      doc,
      text: m[0].trim(),
      source: rule,
      min: isMin ? (suffix === "초과" ? n + 1 : n) : null,
      max: isMin ? null : suffix === "미만" ? n - 1 : n,
      unit,
    };
  }
  return null;
}

/** 서버(text_count.cp949_bytes)와 같은 기준의 바이트 수: 아스키 1바이트, 그 밖(한글 등) 2바이트 */
function countBytes(text: string): number {
  let n = 0;
  for (const ch of text.normalize("NFC").replace(/\r\n?/g, "\n").trim()) n += ch.charCodeAt(0) < 128 ? 1 : 2;
  return n;
}

/** 서버(text_count.py)와 같은 기준으로 센 공백 포함 글자 수: NFC 정규화, 줄바꿈 하나, 앞뒤 공백 제거 */
function countChars(text: string): number {
  return text.normalize("NFC").replace(/\r\n?/g, "\n").trim().length;
}

/** 엑셀·시트에서 복사한 탭 구분 표를 입력칸에서도 읽기 쉽게 ' | '로 (서버도 같은 변환을 해요) */
function tidyExperiences(text: string): string {
  return text.replace(/\t/g, " | ").slice(0, EXPERIENCES_MAX);
}

const CRITERION_STYLES: Record<CriterionFeedback["status"], string> = {
  충족: "bg-eligible-soft text-eligible",
  "보완 필요": "bg-check-soft text-check",
  "판단 어려움": "bg-slate-100 text-ink-muted",
};

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/** 깔때기 질문으로 학생 자신의 소재를 끌어내는 대화. 대화는 이 화면에만 두고 저장하지 않아요. */
function CoachPanel({
  scholarshipId,
  essayIndex,
  onPlan,
}: {
  scholarshipId: string;
  essayIndex: number | null;
  /** 코치가 소재 메모·글의 구성을 주면 부모에 알려서 초안 점검(구성대로 썼는지)에 넘긴다 */
  onPlan: (plan: string) => void;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  // 경험 목록은 이 화면에만 두고, 서버가 대화를 저장하지 않으니 매 요청에 같이 보낸다
  const [experiences, setExperiences] = useState("");
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setConverting(true);
    setFileNote(null);
    try {
      const res = await feedbackApi.convertExperiences(file);
      setExperiences(tidyExperiences(res.text));
      setFileNote(
        `${file.name}에서 불러왔어요.${res.truncated ? " 4,000자를 넘어 뒷부분은 잘렸어요." : ""} 이름·학번·연락처가 있으면 지우고 시작해 주세요.`,
      );
    } catch (e) {
      setFileNote(errorText(e, "파일을 읽지 못했어요. 표를 복사해 붙여 넣어 주세요."));
    } finally {
      setConverting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns, pending]);

  const send = async (message: string) => {
    const text = message.trim();
    if (!text || pending) return;
    const history = turns.slice(-40).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));
    setPending(true);
    setError(null);
    setTurns((prev) => [...prev, { role: "user", content: text }]);
    setInput("");
    try {
      const res = await feedbackApi.coach({
        scholarship_id: scholarshipId,
        essay_index: essayIndex,
        message: text,
        history,
        experiences: experiences.trim() ? experiences : null,
      });
      setTurns((prev) => [...prev, { role: "assistant", content: res.answer }]);
      if (res.answer.includes("글의 구성 제안")) onPlan(res.answer);
    } catch (e) {
      setTurns((prev) => prev.slice(0, -1));
      if (text !== COACH_START) setInput(text);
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

  if (turns.length === 0 && !pending) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-sunken px-[18px] py-4">
        <p className="text-wrap-ko text-[13px] leading-6 text-ink-sub">
          무엇을 써야 할지 막막하면, 질문에 하나씩 답해 보세요. 문항과 평가 요소에 맞춰 넓은 질문에서 구체적인 질문으로 좁혀 가고, 마지막에 내가 한 말을 소재 메모와 글의 구성으로 정리해 드려요.
        </p>
        <div className="flex w-full flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              <ClipboardList className="h-4 w-4 text-brand" />
              정리해 둔 경험 목록이 있으면 파일로 첨부해 주세요
              <span className="font-normal text-ink-muted">(선택)</span>
            </p>
            <input
              ref={fileRef}
              type="file"
              // .xls·.hwp·.hwpx는 읽지 못하지만 고를 수는 있게 두고, 서버가 저장 방법을 안내한다
              accept=".xlsx,.xls,.csv,.tsv,.md,.txt,.docx,.pdf,.hwp,.hwpx"
              className="hidden"
              onChange={(e) => void loadFile(e.target.files?.[0])}
            />
            <Button type="button" size="sm" variant="outline" disabled={converting} onClick={() => fileRef.current?.click()}>
              {converting ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              {converting ? "불러오는 중" : "파일 불러오기"}
            </Button>
          </div>
          <span className="text-xs text-ink-muted">엑셀(.xlsx)·CSV·노션 마크다운(.md)·텍스트·워드·PDF, 2MB까지. 불러온 내용은 아래 칸에서 고칠 수 있어요.</span>
          <textarea
            value={experiences}
            onChange={(e) => setExperiences(tidyExperiences(e.target.value))}
            rows={3}
            aria-label="내 경험 목록"
            placeholder={"파일 대신 엑셀·시트에서 경험 표를 복사해 붙여 넣거나, 한 줄에 하나씩 적어도 돼요.\n예) 2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획\n이름·학번·연락처는 빼고 넣어 주세요."}
            className="text-wrap-ko max-h-60 min-h-[84px] w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand"
          />
          <div className="flex flex-wrap items-start justify-between gap-2">
            {fileNote ? <span className="text-wrap-ko text-xs text-check">{fileNote}</span> : <span />}
            <span className="shrink-0 text-xs tabular-nums text-ink-muted">{experiences.length.toLocaleString()} / {EXPERIENCES_MAX.toLocaleString()}자</span>
          </div>
          <span className="text-xs text-ink-muted">목록에서 이 문항에 맞는 경험을 먼저 골라 드려요. 파일과 목록은 저장하지 않고, 이 화면을 벗어나면 지워져요.</span>
        </div>
        <Button onClick={() => void send(COACH_START)}>
          <MessageCircleQuestion className="h-4 w-4" />
          {experiences.trim() ? "경험 목록으로 소재 찾기 시작" : "소재 찾기 대화 시작"}
        </Button>
        {error && <p className="text-[13px] text-ineligible">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-sunken p-3">
      {experiences.trim() && (
        <p className="text-xs text-ink-muted">내 경험 목록 {experiences.length.toLocaleString()}자를 함께 보고 있어요. 바꾸려면 「처음부터 다시」를 눌러 주세요.</p>
      )}
      <div className="flex max-h-[420px] flex-col gap-3 overflow-y-auto pr-1" aria-live="polite">
        {turns.map((turn, index) =>
          turn.role === "user" ? (
            <div key={index} className="flex justify-end">
              <p className="text-wrap-ko max-w-[85%] whitespace-pre-wrap rounded-[14px_4px_14px_14px] bg-blue-100 px-3.5 py-2.5 text-sm leading-6 text-ink">{turn.content}</p>
            </div>
          ) : (
            <div key={index} className="flex max-w-[92%] flex-col items-start gap-1">
              <p className="text-wrap-ko whitespace-pre-wrap rounded-[4px_14px_14px_14px] border border-line bg-white px-3.5 py-2.5 text-sm leading-6 text-ink">{turn.content}</p>
              {(turn.content.includes("소재 메모") || turn.content.includes("글의 구성")) && (
                <button type="button" onClick={() => void copy(turn.content, index)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
                  {copiedAt === index ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                  {copiedAt === index ? "복사했어요" : "메모·구성 복사"}
                </button>
              )}
            </div>
          ),
        )}
        {pending && (
          <p className="flex items-center gap-1.5 text-xs text-ink-muted"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />질문을 고르고 있어요</p>
        )}
        <div ref={bottomRef} />
      </div>
      {error && <p className="text-[13px] text-ineligible">{error}</p>}
      <form
        className="flex items-end gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, COACH_MESSAGE_MAX))}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder="답이나 구성 단계의 문단을 적어 주세요. 이름·연락처·가족 정보는 쓰지 않아도 돼요. (정리가 필요하면 '정리해 줘')"
          className="text-wrap-ko min-h-[52px] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-brand"
          disabled={pending}
        />
        <Button type="submit" disabled={pending || !input.trim()} aria-label="보내기"><Send className="h-4 w-4" /></Button>
      </form>
      <button type="button" onClick={() => { setTurns([]); setError(null); setInput(""); }} className="self-start text-xs text-ink-muted hover:text-ink">
        처음부터 다시
      </button>
    </div>
  );
}

const PLAN_STYLES: Record<string, string> = {
  있음: "bg-eligible-soft text-eligible",
  약함: "bg-check-soft text-check",
  없음: "bg-ineligible-soft text-ineligible",
};
const CROSS_STYLES: Record<string, string> = {
  중복: "bg-check-soft text-check",
  불일치: "bg-ineligible-soft text-ineligible",
  빠짐: "bg-slate-100 text-ink-sub",
};

function unitLabel(unit: "chars" | "bytes" | null | undefined) {
  return unit === "bytes" ? "바이트" : "자";
}

function ResultBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3">
      <p className="text-[13px] font-bold text-ink-sub">{title}</p>
      {children}
    </div>
  );
}

function ReviewResult({ result, essayTitle }: { result: ReviewResponse; essayTitle: (index: number) => string }) {
  const count = result.count;
  const unit = unitLabel(count.limit_unit);
  const limitNote = count.limit_status === "over" ? " · 분량 넘침" : count.limit_status === "under" ? " · 분량 모자람" : count.limit_status === "ok" ? " · 분량 맞음" : "";
  const fix = result.length_fix;
  const trim = fix?.trim ?? [];
  const expand = fix?.expand ?? [];
  const vague = result.vague ?? [];
  const planCheck = result.plan_check ?? [];
  const crossCheck = result.cross_check ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-xl border border-brand-line bg-brand-soft/50 px-4 py-3">
        <p className="text-wrap-ko text-sm leading-6 text-ink"><span className="mr-1 font-bold">총평</span>{result.summary}</p>
        {result.question_fit && (
          <p className="text-wrap-ko text-[13px] leading-6 text-ink-sub">
            <span className={cn("mr-1.5 rounded-full px-2 py-0.5 text-xs font-bold", CRITERION_STYLES[result.question_fit.status])}>문항 답변 {result.question_fit.status}</span>
            {result.question_fit.advice}
          </p>
        )}
        <p className={cn("text-xs tabular-nums text-ink-muted", count.limit_status && count.limit_status !== "ok" && "font-bold text-ineligible")}>
          공백 포함 {count.chars_with_spaces.toLocaleString()}자 · 공백 제외 {count.chars_without_spaces.toLocaleString()}자 · {count.bytes_cp949.toLocaleString()}바이트
          {count.limit ? ` (분량 ${count.limit}${count.limit_source === "직접 입력" ? ", 직접 입력" : ""})` : ""}{limitNote}
        </p>
      </div>

      {fix && (
        <ResultBlock title={fix.status === "over" ? `분량 맞추기: ${(fix.current - fix.target).toLocaleString()}${unit} 줄여야 해요` : `분량 맞추기: ${(fix.target - fix.current).toLocaleString()}${unit} 더 써야 해요`}>
          {fix.status === "over" && trim.length > 0 && (
            <>
              <ul className="flex flex-col gap-1.5">
                {trim.map((t, i) => (
                  <li key={i} className="text-wrap-ko text-[13px] leading-6">
                    <span className="text-ink-sub">“{t.sentence}”</span>
                    <span className="ml-1 tabular-nums text-xs text-ink-muted">({t.chars.toLocaleString()}{unit})</span>
                    {t.reason && <span className="block text-xs text-ink-muted">{t.reason}</span>}
                  </li>
                ))}
              </ul>
              {fix.after_trim != null && (
                <p className={cn("text-xs font-bold tabular-nums", fix.after_trim_status === "ok" ? "text-eligible" : "text-check")}>
                  이 문장들을 빼거나 줄이면 {fix.current.toLocaleString()} → {fix.after_trim.toLocaleString()}{unit}
                  {fix.after_trim_status === "ok" ? " (분량 맞음)" : " (아직 넘침, 더 줄여야 해요)"}
                </p>
              )}
            </>
          )}
          {fix.status === "under" && expand.map((e, i) => (
            <p key={i} className="text-wrap-ko text-[13px] leading-6 text-ink"><span className="mr-1 font-bold">{e.target}</span>{e.advice}</p>
          ))}
          <p className="text-xs text-ink-muted">글자 수는 프로그램이 정확히 센 값이에요. 어떤 문장을 고칠지는 직접 정해 주세요.</p>
        </ResultBlock>
      )}

      {vague.length > 0 && (
        <ResultBlock title="더 구체적으로 쓸 수 있는 문장">
          <ul className="flex flex-col gap-2">
            {vague.map((v, i) => (
              <li key={i} className="text-wrap-ko text-[13px] leading-6">
                <span className="text-ink-sub">“{v.sentence}”</span>
                <span className="mt-0.5 flex items-start gap-1 text-ink"><MessageCircleQuestion className="mt-1 h-3.5 w-3.5 shrink-0 text-brand" />{v.question}</span>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {planCheck.length > 0 && (
        <ResultBlock title="소재 찾기에서 만든 구성대로 썼는지">
          <ul className="flex flex-col gap-1.5">
            {planCheck.map((p, i) => (
              <li key={i} className="text-wrap-ko flex flex-wrap items-start gap-2 text-[13px] leading-6">
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", PLAN_STYLES[p.status])}>{p.status}</span>
                <span className="font-semibold text-ink">{p.step}</span>
                {p.advice && <span className="w-full text-ink-sub">{p.advice}</span>}
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {crossCheck.length > 0 && (
        <ResultBlock title="다른 문항과 함께 보면">
          <ul className="flex flex-col gap-1.5">
            {crossCheck.map((c, i) => (
              <li key={i} className="text-wrap-ko text-[13px] leading-6">
                <span className={cn("mr-1.5 rounded-full px-2 py-0.5 text-xs font-bold", CROSS_STYLES[c.type])}>{c.type}</span>
                <span className="text-xs text-ink-muted">{c.essays.map(essayTitle).join(" · ")}</span>
                <span className="block text-ink">{c.detail}</span>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}
    </div>
  );
}

function FeedbackSection({ scholarship }: { scholarship: ScholarshipDetail }) {
  const app = scholarship.application;
  const essays = app?.essays ?? [];
  const writingForms = (app?.forms ?? []).filter((form) => form.feedback_upload);
  const criteria = feedbackCriteria(scholarship);
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<"coach" | "review">("coach");
  // 초안·구성·분량·점검 결과는 이 화면 state에만, 문항별로 둔다 (저장하지 않음: 개인정보 원칙)
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [plans, setPlans] = useState<Record<number, string>>({});
  const [usePlan, setUsePlan] = useState(true);
  const [limits, setLimits] = useState<Record<number, string>>({});
  const limitRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ReviewResponse | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const essay = essays[selected];
  const essayIndex = essays.length > 0 ? selected : null;
  const draft = drafts[selected] ?? "";
  const setDraft = (value: string) => setDrafts((prev) => ({ ...prev, [selected]: value }));
  const plan = plans[selected];
  const limitInput = limits[selected] ?? "";
  const maxChars = parseMaxChars(essay?.limit ?? limitInput);
  const otherAnswers = essays
    .map((_, i) => ({ essay_index: i, draft: (drafts[i] ?? "").trim() }))
    .filter((a) => a.essay_index !== selected && a.draft.length > 0);
  const totalLimit = findTotalLimit(app?.writing_rules);
  const writtenEssays = essays.map((_, i) => drafts[i] ?? "").filter((d) => d.trim().length > 0);
  const totalNow = writtenEssays.reduce((sum, d) => sum + (totalLimit?.unit === "bytes" ? countBytes(d) : countChars(d)), 0);
  const totalUnit = totalLimit?.unit === "bytes" ? "바이트" : "자";
  const totalGap = !totalLimit
    ? null
    : totalLimit.max != null && totalNow > totalLimit.max
      ? { over: true, n: totalNow - totalLimit.max }
      : totalLimit.min != null && totalNow < totalLimit.min
        ? { over: false, n: totalLimit.min - totalNow }
        : null;
  const essayTitle = (i: number) => essays[i]?.title?.replace(/\s*\(.*\)$/, "") ?? `문항 ${i + 1}`;
  const hasWriting = essays.length > 0 || writingForms.length > 0;
  const feedbackByCriterion = new Map((result?.criteria ?? []).map((c) => [c.criterion, c]));

  const changeEssay = (index: number) => {
    setSelected(index);
    setResult(null);
    setReviewError(null);
  };

  const runReview = async () => {
    setReviewing(true);
    setReviewError(null);
    try {
      setResult(
        await feedbackApi.review({
          scholarship_id: scholarship.id,
          essay_index: essayIndex,
          draft,
          limit_override: !essay?.limit && limitInput.trim() ? limitInput.trim() : null,
          plan: usePlan && plan ? plan : null,
          other_answers: otherAnswers,
        }),
      );
    } catch (e) {
      setResult(null);
      setReviewError(errorText(e, "점검 결과를 받지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setReviewing(false);
    }
  };

  return (
    <section aria-label="지원서 피드백" className="surface flex min-w-0 flex-col gap-4 rounded-[18px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">지원서 준비</h2>
        {essays.length > 1 && (
          <select
            value={selected}
            onChange={(e) => changeEssay(Number(e.target.value))}
            aria-label="문항 선택"
            className="min-h-10 max-w-full rounded-[10px] border border-slate-300 bg-white px-3 text-[13px] font-medium text-ink"
          >
            {essays.map((e, i) => (
              <option key={i} value={i}>{e.title ?? `문항 ${i + 1}`}</option>
            ))}
          </select>
        )}
      </div>

      {scholarship.purpose && (
        <p className="text-wrap-ko rounded-xl bg-sunken px-4 py-3 text-[13px] leading-6 text-ink-sub">
          <span className="mr-1 font-bold text-ink">장학 취지</span>{scholarship.purpose}
        </p>
      )}

      {totalLimit && (
        <div className="text-wrap-ko flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-sunken px-4 py-2.5" title={totalLimit.source}>
          <span className="text-sm font-bold text-ink">{totalLimit.doc}</span>
          <span className="whitespace-nowrap rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">전체 {totalLimit.text}</span>
          <span className="text-[13px] tabular-nums text-ink-sub">
            {essays.length > 1 ? `문항 ${essays.length}개 중 ${writtenEssays.length}개 작성 · ` : ""}지금 합계 {totalNow.toLocaleString()}{totalUnit}
            {totalGap && (
              <span className={cn("ml-1 font-bold", totalGap.over ? "text-ineligible" : "text-check")}>
                ({totalGap.n.toLocaleString()}{totalUnit} {totalGap.over ? "넘침" : "모자람"})
              </span>
            )}
            {!totalGap && totalNow > 0 && (totalLimit.min != null || totalLimit.max != null) && <span className="ml-1 font-bold text-eligible">(맞음)</span>}
          </span>
        </div>
      )}

      {essay ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-bold text-ink-sub">{essay.title ?? "문항"} (공고 원문)</p>
          <p className="text-wrap-ko rounded-xl border border-line px-4 py-3 text-sm leading-6 text-ink">
            {essay.prompt}
            {essay.limit ? (
              <span className="ml-1.5 whitespace-nowrap rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">{essay.limit}</span>
            ) : limitInput.trim() ? (
              <span className="ml-1.5 whitespace-nowrap rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">{limitInput.trim()} · 직접 입력</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode("review");
                  window.setTimeout(() => limitRef.current?.focus(), 0);
                }}
                className="ml-1.5 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-ink-muted hover:bg-slate-200 hover:text-ink"
                title="공고 데이터에 분량이 없어요. 양식에 적힌 분량을 넣으면 초안 점검에서 정확히 세어 드려요."
              >
                분량 정보 없음 · 직접 입력
              </button>
            )}
          </p>
        </div>
      ) : (
        <p className="flex items-start gap-2 rounded-xl bg-sunken px-4 py-3 text-[13px] leading-6 text-ink-sub">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {writingForms.length > 0
            ? `공고 본문에는 문항이 없어요. 첨부 양식(${writingForms.map((f) => f.name).join(", ")})에서 문항을 확인해 주세요.`
            : "이 공고에는 작성해야 하는 지원서 문항이 없어요. 서류 체크리스트만 준비하면 돼요."}
        </p>
      )}

      {criteria.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-bold text-ink-sub">공고에서 뽑은 평가 요소 {criteria.length}개</p>
          <ul className="flex flex-col gap-2">
            {criteria.map((c, i) => {
              const fb = feedbackByCriterion.get(c.label);
              return (
                <li key={`${c.label}-${i}`} className="flex flex-col gap-2 rounded-xl border border-line px-3.5 py-3">
                  <div className="flex items-start gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft font-display text-xs font-bold text-brand">{i + 1}</span>
                    <span className="text-wrap-ko min-w-0 flex-1 text-sm font-bold text-ink">{c.label}</span>
                    {c.weight && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-ink-sub">{c.weight}</span>}
                    {fb && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", CRITERION_STYLES[fb.status])}>{fb.status}</span>}
                  </div>
                  {fb?.evidence && (
                    <p className="text-wrap-ko border-l-2 border-brand-line pl-3 text-[13px] leading-6 text-ink-sub">내 초안: “{fb.evidence}”</p>
                  )}
                  {fb?.advice && <p className="text-wrap-ko text-[13px] leading-6 text-ink">{fb.advice}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {hasWriting && (
        <div role="tablist" aria-label="지원서 준비 방법" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          {([["coach", "1. 소재 찾기 대화"], ["review", "2. 초안 점검"]] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => setMode(key)}
              className={cn("min-h-10 rounded-lg text-[13px] font-bold", mode === key ? "bg-white text-ink shadow-sm" : "text-ink-muted hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {hasWriting && mode === "coach" && (
        <CoachPanel
          key={`${scholarship.id}:${selected}`}
          scholarshipId={scholarship.id}
          essayIndex={essayIndex}
          onPlan={(text) => setPlans((prev) => ({ ...prev, [selected]: text }))}
        />
      )}

      {hasWriting && mode === "review" && (
        <>
          <label className="flex flex-col gap-2 rounded-2xl border border-line bg-sunken px-[18px] py-4">
            <span className="flex justify-between gap-2 text-xs text-ink-muted">
              <span className="flex items-center gap-1"><PenLine className="h-3.5 w-3.5" />내 초안</span>
              <span className={cn("tabular-nums", maxChars && countChars(draft) > maxChars && "font-bold text-ineligible")}>
                {countChars(draft).toLocaleString()}{maxChars ? ` / ${maxChars.toLocaleString()}자` : "자"}
              </span>
            </span>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, DRAFT_MAX))}
              rows={7}
              placeholder="직접 쓴 초안을 붙여 넣으세요. 이 화면을 벗어나면 지워지고, 어디에도 저장하지 않아요."
              className="text-wrap-ko w-full resize-y bg-transparent text-sm leading-7 text-ink outline-none placeholder:text-ink-muted"
            />
          </label>
          {!essay?.limit && (
            <label className="flex flex-wrap items-center gap-2 text-[13px] text-ink-sub">
              <span className="font-semibold">분량 제한</span>
              <input
                ref={limitRef}
                value={limitInput}
                onChange={(e) => setLimits((prev) => ({ ...prev, [selected]: e.target.value.slice(0, 40) }))}
                placeholder="양식에 적힌 대로, 예: 1,000자 이내"
                className="min-h-9 w-56 rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] outline-none focus:border-brand"
              />
              <span className="text-xs text-ink-muted">공고 데이터에 분량이 없어요. 넣으면 넘치거나 모자란 만큼 정확히 세어 드려요.</span>
            </label>
          )}
          {(plan || otherAnswers.length > 0) && (
            <div className="flex flex-col gap-1 text-xs text-ink-sub">
              {plan && (
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={usePlan} onChange={(e) => setUsePlan(e.target.checked)} />
                  소재 찾기에서 만든 글의 구성대로 썼는지도 점검해요
                </label>
              )}
              {otherAnswers.length > 0 && (
                <span>다른 문항 초안 {otherAnswers.length}개({otherAnswers.map((a) => essayTitle(a.essay_index)).join(", ")})와 겹치거나 어긋나는 곳도 함께 봐요.</span>
              )}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Button size="lg" className="w-fit" onClick={() => void runReview()} disabled={reviewing || countChars(draft) < REVIEW_MIN}>
              {reviewing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {reviewing ? "점검하고 있어요" : "평가 요소 기준으로 점검받기"}
            </Button>
            {countChars(draft) < REVIEW_MIN && <span className="text-xs text-ink-muted">{REVIEW_MIN}자 이상 붙여 넣으면 점검할 수 있어요.</span>}
            {reviewError && <span className="text-[13px] text-ineligible">{reviewError}</span>}
          </div>
          {result && <ReviewResult result={result} essayTitle={essayTitle} />}
        </>
      )}

      {app?.ai_policy && (
        <p className="text-wrap-ko flex items-start gap-2 rounded-xl border border-check-line bg-check-soft px-3.5 py-3 text-[13px] leading-6 text-check">
          <Info className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>AI 활용 규정(공고 원문)</strong> {app.ai_policy}</span>
        </p>
      )}

      <p className="flex items-start gap-2 rounded-xl bg-slate-100 px-3.5 py-3 text-[13px] text-ink-sub">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        SSA는 지원서를 대신 써 드리지 않아요. 소재를 함께 찾고, 직접 쓴 초안이 평가 요소를 보여 주는지만 알려 드려요.
      </p>
    </section>
  );
}

/* ---------- 공고를 고르지 않았을 때 ---------- */

function ScholarshipPicker({ studentId }: { studentId: string }) {
  const [items, setItems] = useState<ScholarshipListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    scholarshipApi.list(studentId).then(
      (res) => setItems(res.items.filter((item) => !item.closed)),
      (e) => setError(e instanceof ApiError ? e.message : "장학 리스트를 불러오지 못했어요."),
    );
  }, [studentId]);

  if (error) return <EmptyState title="리스트를 불러오지 못했어요" description={error} />;
  if (!items) return <Loading label="준비할 장학금을 불러오고 있어요." />;
  if (items.length === 0) return <EmptyState title="준비할 장학금이 없어요" description="마감 전인 공고가 없어요." />;
  return (
    <div className="grid gap-3">
      <p className="text-sm text-ink-sub">준비할 장학금을 골라 주세요. 미충족 공고는 뒤쪽에 있어요.</p>
      {[...items].sort((a, b) => Number(a.status === "ineligible") - Number(b.status === "ineligible")).map((item) => (
        <Link key={item.scholarship_id} to={`/prepare?scholarship_id=${encodeURIComponent(item.scholarship_id)}`} className="surface flex items-center gap-4 p-4 transition-colors hover:border-brand-line hover:bg-brand-soft/40">
          <DdayBadge label={item.dday} isClosed={item.closed} rolling={item.rolling} className="h-11 min-w-16" />
          <div className="min-w-0 flex-1">
            <StatusBadge status={item.status} />
            <p className="text-wrap-ko mt-1.5 font-bold text-ink">{item.name}</p>
          </div>
          <span className="shrink-0 text-sm font-semibold text-brand">준비하기</span>
        </Link>
      ))}
    </div>
  );
}

/* ---------- 페이지 ---------- */

function checklistText(name: string, documents: DocumentsResult | null): string {
  const lines = sortDocuments((documents?.documents ?? []).filter((d) => !isPlaceholderDocument(d.name))).map((d) => `- [ ] ${d.name}${d.required ? "" : " (선택)"}${d.start_by ? ` · ${formatMonthDay(d.start_by)}까지 발급 시작` : ""}`);
  return [`# ${name} 서류 체크리스트`, ...lines].join("\n");
}

export default function PreparePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const scholarshipId = searchParams.get("scholarship_id");
  const [scholarship, setScholarship] = useState<ScholarshipDetail | null>(null);
  const [dday, setDday] = useState<DdayResult | null>(null);
  const [documents, setDocuments] = useState<DocumentsResult | null>(null);
  const [documentsFailed, setDocumentsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!scholarshipId) return;
    setError(null);
    setScholarship(null);
    try {
      const docsRequest = scholarshipApi.documents(scholarshipId).then((value) => ({ value, failed: false }), () => ({ value: null, failed: true }));
      const [s, d, docs] = await Promise.all([scholarshipApi.get(scholarshipId), scholarshipApi.dday(scholarshipId), docsRequest]);
      setScholarship(s);
      setDday(d);
      setDocuments(docs.value);
      setDocumentsFailed(docs.failed);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "장학금 정보를 불러오지 못했어요.");
    }
  }, [scholarshipId]);

  useEffect(() => {
    void load();
  }, [load]);

  const copyChecklist = async () => {
    if (!scholarship) return;
    try {
      await navigator.clipboard.writeText(checklistText(scholarship.name, documents));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (!studentId) return null;

  if (!scholarshipId) {
    return (
      <Layout>
        <header className="mb-6"><p className="eyebrow">APPLICATION PREP</p><h1 className="mt-2 text-[28px] font-bold text-ink">지원 준비</h1></header>
        <ScholarshipPicker studentId={studentId} />
      </Layout>
    );
  }

  const deadline = dday?.school ?? dday?.foundation ?? null;
  const deadlineTitle = dday?.school ? "교내 마감" : "재단 마감";

  return (
    <Layout>
      <Link to={`/scholarships/${encodeURIComponent(scholarshipId)}`} className="mb-5 inline-flex items-center gap-1 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" />결과 상세로
      </Link>
      {error ? (
        <EmptyState title="장학금 정보를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      ) : !scholarship ? (
        <Loading label="지원 준비 정보를 불러오고 있어요." />
      ) : (
        <>
          <header className="mb-[22px] flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-wrap-ko text-[13px] text-ink-muted">{scholarship.name}</span>
              <h1 className="text-[28px] font-bold text-ink">지원 준비</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {scholarship.rolling ? (
                <span className="rounded-xl bg-brand-deep px-4 py-2.5 text-sm font-bold text-white">상시 모집</span>
              ) : deadline ? (
                <span className="inline-flex items-baseline gap-2 rounded-xl bg-brand-deep px-4 py-2.5 text-white">
                  <span className="font-display text-xl font-bold tabular-nums text-brand-ink">{deadline.closed ? "마감" : deadline.label}</span>
                  <span className="text-[13px] text-blue-100">{deadlineTitle} {formatDeadline(deadline.deadline)}</span>
                </span>
              ) : null}
              <Button variant="outline" className="min-h-11" onClick={() => void copyChecklist()} disabled={!documents?.documents.some((d) => !isPlaceholderDocument(d.name))}>
                {copied ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />}
                {copied ? "복사했어요" : "체크리스트 복사"}
              </Button>
            </div>
          </header>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <ChecklistSection key={`${studentId}:${scholarship.id}`} documents={documents} failed={documentsFailed} studentId={studentId} scholarship={scholarship} />
            <FeedbackSection key={scholarship.id} scholarship={scholarship} />
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => navigate(`/chat?scholarship_id=${encodeURIComponent(scholarshipId)}`)}>AI에게 자격 묻기</Button>
          </div>
        </>
      )}
    </Layout>
  );
}
