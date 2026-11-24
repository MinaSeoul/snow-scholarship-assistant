import { ArrowLeft, Check, CheckCircle2, ClipboardCopy, Clock, ExternalLink, FileText, Info, PenLine, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ApiError,
  scholarshipApi,
  scholarshipFileUrl,
  type DdayResult,
  type DocumentItem,
  type DocumentsResult,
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

/* ---------- 오른쪽: 지원서 피드백 ---------- */

function parseLimit(limit: string | null | undefined): number | null {
  const digits = limit?.replace(/,/g, "").match(/\d+/);
  return digits ? Number(digits[0]) : null;
}

function FeedbackSection({ scholarship }: { scholarship: ScholarshipDetail }) {
  const app = scholarship.application;
  const essays = app?.essays ?? [];
  const writingForms = (app?.forms ?? []).filter((form) => form.feedback_upload);
  const criteria = (app?.evaluation ?? []).length
    ? (app?.evaluation ?? []).map((e) => ({ label: e.item, weight: e.weight != null ? `${Math.round(e.weight * 100)}%` : null }))
    : (scholarship.evaluation_points ?? []).map((point) => ({ label: point, weight: null }));
  const [selected, setSelected] = useState(0);
  // 초안은 이 화면 state에만 둔다 (저장하지 않음: 개인정보 원칙)
  const [draft, setDraft] = useState("");
  const essay = essays[selected];
  const limit = parseLimit(essay?.limit);
  const hasWriting = essays.length > 0 || writingForms.length > 0;

  return (
    <section aria-label="지원서 피드백" className="surface flex min-w-0 flex-col gap-4 rounded-[18px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">지원서 피드백</h2>
        {essays.length > 1 && (
          <select
            value={selected}
            onChange={(e) => setSelected(Number(e.target.value))}
            aria-label="문항 선택"
            className="min-h-10 rounded-[10px] border border-slate-300 bg-white px-3 text-[13px] font-medium text-ink"
          >
            {essays.map((e, i) => (
              <option key={i} value={i}>문항 {i + 1}{e.title ? ` · ${e.title}` : ""}</option>
            ))}
          </select>
        )}
      </div>

      {scholarship.purpose && (
        <p className="text-wrap-ko rounded-xl bg-sunken px-4 py-3 text-[13px] leading-6 text-ink-sub">
          <span className="mr-1 font-bold text-ink">장학 취지</span>{scholarship.purpose}
        </p>
      )}

      {essay ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-bold text-ink-sub">문항{essays.length > 1 ? ` ${selected + 1}` : ""} (공고 원문)</p>
          <p className="text-wrap-ko rounded-xl border border-line px-4 py-3 text-sm leading-6 text-ink">
            {essay.title && <span className="mr-1 font-bold">{essay.title}</span>}{essay.prompt}
            {essay.limit && <span className="ml-1 text-ink-muted">({essay.limit})</span>}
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

      {hasWriting && (
        <label className="flex flex-col gap-2 rounded-2xl border border-line bg-sunken px-[18px] py-4">
          <span className="flex justify-between gap-2 text-xs text-ink-muted">
            <span className="flex items-center gap-1"><PenLine className="h-3.5 w-3.5" />내 초안</span>
            <span className={cn("tabular-nums", limit && draft.length > limit && "font-bold text-ineligible")}>
              {draft.length.toLocaleString()}{limit ? ` / ${limit.toLocaleString()}자` : "자"}
            </span>
          </span>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={7}
            placeholder="직접 쓴 초안을 붙여 넣으세요. 이 화면을 벗어나면 지워지고, 어디에도 저장하지 않아요."
            className="text-wrap-ko w-full resize-y bg-transparent text-sm leading-7 text-ink outline-none placeholder:text-ink-muted"
          />
        </label>
      )}

      {criteria.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-bold text-ink-sub">공고에서 뽑은 평가 요소 {criteria.length}개</p>
          <ul className="flex flex-col gap-2">
            {criteria.map((c, i) => (
              <li key={`${c.label}-${i}`} className="flex items-start gap-3 rounded-xl border border-line px-3.5 py-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft font-display text-xs font-bold text-brand">{i + 1}</span>
                <span className="text-wrap-ko min-w-0 flex-1 text-sm font-bold text-ink">{c.label}</span>
                {c.weight && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-ink-sub">{c.weight}</span>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-muted">초안을 점검하면 요소마다 충족·보완 필요를 알려 드려요.</p>
        </div>
      )}

      {app?.ai_policy && (
        <p className="text-wrap-ko flex items-start gap-2 rounded-xl border border-check-line bg-check-soft px-3.5 py-3 text-[13px] leading-6 text-check">
          <Info className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>AI 활용 규정(공고 원문)</strong> {app.ai_policy}</span>
        </p>
      )}

      <p className="flex items-start gap-2 rounded-xl bg-slate-100 px-3.5 py-3 text-[13px] text-ink-sub">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        SSA는 지원서를 대신 써 드리지 않아요. 작성 방향과 평가 요소 충족 여부만 알려 드려요.
      </p>

      {hasWriting && (
        <div className="flex flex-col gap-1.5">
          <Button size="lg" disabled className="w-fit">평가 요소 기준으로 점검받기</Button>
          <span className="text-xs text-ink-muted">지원서 피드백 챗봇을 연결하는 중이에요. 연결되면 바로 점검할 수 있어요.</span>
        </div>
      )}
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
