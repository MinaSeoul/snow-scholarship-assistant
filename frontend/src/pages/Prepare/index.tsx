import { Count, SectionTitle } from "@/components/common/SectionTitle";
import { ArrowLeft, Check, CheckCircle2, ClipboardCopy, Clock, ExternalLink, FileText, Info, PenLine, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ApiError,
  scholarshipApi,
  attachmentUrl,
  type DdayResult,
  type DocumentItem,
  type DocumentsResult,
  type ScholarshipDetail,
  type ScholarshipListResponse,
} from "@/api/client";
import { ListItemCard } from "@/components/common/ListItemCard";
import { Pagination } from "@/components/common/Pagination";
import { nextDeadline } from "@/lib/deadline";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { documentLabel, formatDeadline, formatMonthDay, isPlaceholderDocument, safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  EMPTY_ESSAY,
  STATUS_DOT,
  STATUS_LABELS,
  countChars,
  essayStatus,
  findTotalLimit,
  localWritingStorage,
  shortEssayTitle,
  totalLimitLabel,
  type WritingDoc,
} from "./writing";

// 화면 구성은 Claude Design 시안(docs/design/4_prepare.html): 왼쪽 서류 체크리스트, 오른쪽 지원서 요약 (작성은 /prepare/write)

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
        done ? "border-line bg-purple-50" : first ? "border-[1.5px] border-brand-light bg-brand-soft" : "border-line bg-white",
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
          <span className={cn("text-wrap-ko font-bold", done ? "text-ink-sub line-through" : "text-ink")}>{documentLabel(item.name)}</span>
          <span className={cn("rounded-md px-2 py-0.5 text-xs", item.required ? "bg-brand-soft font-bold text-brand" : "bg-purple-100 text-ink-sub")}>{item.required ? "필수" : "선택"}</span>
          <span className="rounded-md bg-purple-100 px-2 py-0.5 text-xs text-ink-sub">{kindLabel}</span>
        </div>
        {item.kind === "issuer" && item.issuer && (
          <p className="text-wrap-ko text-[13px] text-ink-sub">
            {item.issuer.how || "발급 방법은 발급처에서 확인"}{item.issuer.lead_days > 0 && ` · 약 ${item.issuer.lead_days}영업일`}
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
        aria-label={done ? `${documentLabel(item.name)} 준비 완료 (눌러서 해제)` : `${documentLabel(item.name)} 준비했으면 체크`}
        title={done ? "준비 완료 (눌러서 해제)" : "준비했으면 체크"}
        className="grid h-9 w-9 shrink-0 place-items-center self-center rounded-lg transition-colors hover:bg-purple-50"
      >
        {/* 글자 없이 체크박스 모양만 보여 눌러서 체크하는 칸임을 알린다 */}
        <span
          aria-hidden
          className={cn("grid h-6 w-6 place-items-center rounded-md border-2 transition-colors", done ? "border-eligible-solid bg-eligible-solid text-white" : "border-slate-400 bg-white")}
        >
          {done && <Check className="h-4 w-4" strokeWidth={3} />}
        </span>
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
          <SectionTitle>서류 체크리스트</SectionTitle>
          {items.length > 0 && (
            <span className="text-sm text-ink-sub">
              <Count>{doneCount} / {items.length}</Count> 완료
            </span>
          )}
        </div>
        {items.length > 0 && (
          <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="서류 준비 진행률" className="h-2 overflow-hidden rounded-full bg-purple-100">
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
        <p className="flex items-start gap-2 rounded-xl bg-purple-50 p-4 text-sm text-ink-sub"><FileText className="h-5 w-5 shrink-0 text-slate-400" />제출 서류 정보를 불러오지 못했어요. 공고 원문에서 직접 확인해 주세요.</p>
      ) : items.length === 0 ? (
        <p className="flex items-start gap-2 rounded-xl bg-purple-50 p-4 text-sm text-ink-sub"><FileText className="h-5 w-5 shrink-0 text-slate-400" />이 공고에는 따로 낼 서류가 없거나 서류 정보가 아직 없어요. 공고 원문에서 확인해 주세요.</p>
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
              const href = safeUrl(form.download_url) ?? attachmentUrl(scholarship, form.raw_file, null, true);
              return href ? (
                <li key={`${form.name}-${index}`}>
                  <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-full border border-brand-line bg-white px-3 text-xs font-semibold text-brand hover:bg-purple-50">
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

/* ---------- 오른쪽: 지원서 요약 (작성은 /prepare/write) ---------- */

/** 지원서 문항·작성 현황 요약과 작성 화면 바로가기. 작성 내용은 이 브라우저에만 저장돼 있어 여기서 읽어 보여 준다. */
/** 공고 본문 문항이나 첨부 지원서 양식처럼 학생이 직접 써야 하는 것이 있는지 */
function needsWriting(scholarship: ScholarshipDetail) {
  const app = scholarship.application;
  return (app?.essays?.length ?? 0) > 0 || (app?.forms ?? []).some((form) => form.feedback_upload);
}

function WritingSummary({ scholarship, studentId }: { scholarship: ScholarshipDetail; studentId: string }) {
  const navigate = useNavigate();
  const app = scholarship.application;
  const essays = app?.essays ?? [];
  const writingForms = (app?.forms ?? []).filter((form) => form.feedback_upload);
  const hasWriting = needsWriting(scholarship);
  const totalLimit = findTotalLimit(app?.writing_rules);
  const [doc, setDoc] = useState<WritingDoc | null>(null);

  useEffect(() => {
    void localWritingStorage.load(studentId, scholarship.id).then(setDoc);
  }, [studentId, scholarship.id]);

  const essayOf = (i: number) => doc?.essays[i] ?? EMPTY_ESSAY;
  const limitOf = (i: number) => essays[i]?.limit ?? (essayOf(i).limitOverride.trim() || null);
  const statuses = essays.map((_, i) => essayStatus(essayOf(i), limitOf(i)));
  const written = statuses.filter((st) => st !== "empty").length;
  const reviewed = statuses.filter((st) => st === "reviewed").length;
  const open = (essay?: number) =>
    navigate(`/prepare/write?scholarship_id=${encodeURIComponent(scholarship.id)}${essay !== undefined ? `&essay=${essay}` : ""}`);

  return (
    <section aria-label="지원서" className="surface flex min-w-0 flex-col gap-4 rounded-[18px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>지원서 준비</SectionTitle>
        {essays.length > 0 && (
          <span className="text-[13px] text-ink-sub">
            문항 {essays.length}개 중 <Count>{written}개</Count> 작성{reviewed > 0 && <> · <Count>{reviewed}개</Count> 점검 완료</>}
          </span>
        )}
      </div>

      {scholarship.purpose && (
        <p className="text-wrap-ko rounded-xl bg-purple-50 px-4 py-3 text-[13px] leading-6 text-ink-sub">
          <span className="mr-1 font-bold text-ink">장학 취지</span>{scholarship.purpose}
        </p>
      )}

      {totalLimit && (
        <p className="text-[13px] text-ink-sub" title={`공고 원문: ${totalLimit.source}`}>
          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">{totalLimitLabel(totalLimit, essays.length)}</span>
          {essays.length > 1 && <span className="ml-1.5 text-xs text-ink-muted">문항별 분량은 정해져 있지 않아요</span>}
        </p>
      )}

      {essays.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {essays.map((e, i) => (
            <li key={i}>
              <button type="button" onClick={() => open(i)} className="flex w-full items-start gap-3 rounded-xl border border-line px-3.5 py-3 text-left hover:border-brand-line hover:bg-purple-50">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line font-display text-xs font-bold tabular-nums text-ink">{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1">
                  <span className="text-wrap-ko block text-sm font-bold text-ink">{shortEssayTitle(e.title, i)}</span>
                  <span className="text-wrap-ko block text-[13px] leading-6 text-ink-sub">{e.prompt}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-sub">
                    <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[statuses[i]])} />{STATUS_LABELS[statuses[i]]}
                  </span>
                  <span className="text-xs tabular-nums text-ink-muted">{countChars(essayOf(i).draft).toLocaleString()}자{limitOf(i) ? ` · ${limitOf(i)}` : ""}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-start gap-2 rounded-xl bg-purple-50 px-4 py-3 text-[13px] leading-6 text-ink-sub">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {/* 문항이 아예 없는 공고는 이 칸 자체를 띄우지 않아서, 여기 오면 첨부 양식만 있는 경우다 */}
          {`공고 본문에는 문항이 없어요. 첨부 양식(${writingForms.map((f) => f.name).join(", ")})의 문항을 보며 쓸 수 있어요.`}
        </p>
      )}

      {hasWriting && (
        <div className="flex flex-col gap-1.5">
          <Button size="lg" className="w-fit" onClick={() => open(essays.length > 1 ? undefined : 0)}>
            <PenLine className="h-4 w-4" />{written ? "지원서 이어서 쓰기" : "지원서 작성하기"}
          </Button>
          <span className="text-xs text-ink-muted">소재 찾기 대화, 문항별 초안 쓰기와 점검을 한 화면에서 해요. 초안은 이 브라우저에만 저장돼요.</span>
        </div>
      )}

      {app?.ai_policy && (
        <p className="text-wrap-ko flex items-start gap-2 rounded-xl border border-check-line bg-check-soft px-3.5 py-3 text-[13px] leading-6 text-check">
          <Info className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>AI 활용 규정(공고 원문)</strong> {app.ai_policy}</span>
        </p>
      )}

      <p className="flex items-start gap-2 rounded-xl bg-purple-100 px-3.5 py-3 text-[13px] text-ink-sub">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        SSA는 지원서를 대신 써 드리지 않아요. 소재를 함께 찾고, 직접 쓴 초안이 평가 요소를 보여 주는지만 알려 드려요.
      </p>
    </section>
  );
}

/* ---------- 공고를 고르지 않았을 때 ---------- */

/** 공고 고르기 한 페이지에 보여 줄 공고 수 */
const PICKER_PAGE_SIZE = 10;

function ScholarshipPicker({ studentId }: { studentId: string }) {
  // 마감 전 공고만, 서버 추천순(지원 가능 → 확인 필요 → 미충족)으로 페이지를 나눠 받는다
  // 지금 페이지는 주소(?page=)에 둬서 공고를 골랐다가 뒤로 와도 같은 페이지
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = Number(searchParams.get("page"));
  const page = Number.isInteger(requested) && requested >= 1 ? requested : 1;
  const [data, setData] = useState<ScholarshipListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    scholarshipApi.list(studentId, { exclude_closed: true, page, size: PICKER_PAGE_SIZE }).then(
      (res) => {
        if (!alive) return;
        setData(res);
        setLoading(false);
        // 마지막 페이지보다 큰 번호로 들어오면 서버가 마지막 페이지를 보내 준다 → 주소도 맞춘다
        if (res.page && res.page !== page) setSearchParams(res.page > 1 ? { page: String(res.page) } : {}, { replace: true });
      },
      (e) => {
        if (!alive) return;
        setError(e instanceof ApiError ? e.message : "장학 리스트를 불러오지 못했어요.");
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [studentId, page, setSearchParams]);

  function goToPage(next: number) {
    setSearchParams(next > 1 ? { page: String(next) } : {});
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (error) return <EmptyState title="리스트를 불러오지 못했어요" description={error} />;
  if (!data) return <Loading label="준비할 장학금을 불러오고 있어요." />;
  if (data.total === 0) return <EmptyState title="준비할 장학금이 없어요" description="마감 전인 공고가 없어요." />;
  return (
    <div aria-busy={loading} className={cn("transition-opacity", loading && "pointer-events-none opacity-60")}>
      <SectionTitle count={data.total} className="mb-3">장학 공고</SectionTitle>
      <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
        {data.items.map((item) => (
          <ListItemCard
            key={item.scholarship_id}
            item={item}
            deadline={nextDeadline(item)}
            detailHref={`/prepare?scholarship_id=${encodeURIComponent(item.scholarship_id)}`}
            actionLabel="준비하기"
          />
        ))}
      </div>
      <Pagination page={data.page ?? page} totalPages={data.total_pages ?? 1} onChange={goToPage} className="mt-6" />
    </div>
  );
}

/* ---------- 페이지 ---------- */

function checklistText(name: string, documents: DocumentsResult | null): string {
  const lines = sortDocuments((documents?.documents ?? []).filter((d) => !isPlaceholderDocument(d.name))).map((d) => `- [ ] ${documentLabel(d.name)}${d.required ? "" : " (선택)"}${d.start_by ? ` · ${formatMonthDay(d.start_by)}까지 발급 시작` : ""}`);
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
        <PageTitle eyebrow="APPLICATION PREP" title="지원 준비" description="지원해 볼 만한 공고부터 모았어요. 준비할 장학금을 골라 주세요." />
        <ScholarshipPicker studentId={studentId} />
      </Layout>
    );
  }

  const deadline = dday?.school ?? dday?.foundation ?? null;
  const deadlineTitle = dday?.school ? "교내 마감" : "재단 마감";

  return (
    <Layout>
      {(error || !scholarship) && (
        <Link to={`/scholarships/${encodeURIComponent(scholarshipId)}`} className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" />결과 상세로
        </Link>
      )}
      {error ? (
        <EmptyState title="장학금 정보를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />
      ) : !scholarship ? (
        <Loading label="지원 준비 정보를 불러오고 있어요." />
      ) : (
        <>
          <PageTitle
            eyebrow="APPLICATION PREP"
            title="지원 준비"
            description={scholarship.name}
            back={{ to: `/scholarships/${encodeURIComponent(scholarshipId)}`, label: "결과 상세로" }}
            action={<>
              {scholarship.rolling ? (
                <span className="inline-flex h-12 items-center rounded-xl bg-brand-deep px-4 text-sm font-bold text-white">상시 모집</span>
              ) : deadline ? (
                <span className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-deep px-4 text-white">
                  <span className="font-display text-xl font-bold tabular-nums text-brand-ink">{deadline.closed ? "마감" : deadline.label}</span>
                  <span className="text-[13px] text-purple-100">{deadlineTitle} {formatDeadline(deadline.deadline)}</span>
                </span>
              ) : null}
              <Button variant="outline" className="h-12 rounded-xl border-brand-deep px-4 text-sm font-bold text-brand-deep hover:bg-purple-50" onClick={() => void copyChecklist()} disabled={!documents?.documents.some((d) => !isPlaceholderDocument(d.name))}>
                {copied ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />}
                {copied ? "복사했어요" : "체크리스트 복사"}
              </Button>
            </>}
          />
          {/* 서류 체크리스트 아래에 「지원서 준비」를 이어서 보여 준다. 쓸 문항(본문 문항·첨부 양식)이 없으면 「지원서 준비」는 빼고 체크리스트만 보여 준다 */}
          {needsWriting(scholarship) ? (
            <div className="flex flex-col gap-6">
              <ChecklistSection key={`${studentId}:${scholarship.id}`} documents={documents} failed={documentsFailed} studentId={studentId} scholarship={scholarship} />
              <WritingSummary key={`${studentId}:${scholarship.id}`} scholarship={scholarship} studentId={studentId} />
            </div>
          ) : (
            <ChecklistSection key={`${studentId}:${scholarship.id}`} documents={documents} failed={documentsFailed} studentId={studentId} scholarship={scholarship} />
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => navigate(`/chat?scholarship_id=${encodeURIComponent(scholarshipId)}`)}>AI에게 자격 묻기</Button>
          </div>
        </>
      )}
    </Layout>
  );
}
