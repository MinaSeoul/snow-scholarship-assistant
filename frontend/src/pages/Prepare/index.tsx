import { Count, SectionTitle } from "@/components/common/SectionTitle";
import { ArrowLeft, Check, Copy, Clock, Download, ExternalLink, FileText, Info, MessageCircleQuestion, PenLine, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  ApiError,
  scholarshipApi,
  attachmentUrl,
  type DdayResult,
  type DocumentItem,
  type DocumentsResult,
  type ScholarshipDetail,
} from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { ApplyButton } from "@/components/common/ApplyButton";
import { DetailCard, ItemFact, TextLink } from "@/components/common/DetailParts";
import { DdayBadge } from "@/components/common/DdayBadge";
import { GroupLabel, groupByDate, splitName } from "@/pages/ScholarshipDetail/DocumentsSection";
import { documentLabel, firstSourceUrl, formatDeadline, isPlaceholderDocument, safeUrl } from "@/lib/format";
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
  normalizeLimitInput,
} from "./writing";
import { CompletionDialog } from "./CompletionDialog";
import { completionGuide, type CompletionGuide } from "./completion";

// 서류 체크리스트와 지원서 요약. 작성 화면은 /prepare/write.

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

function DocumentStep({ item, done, onToggle }: { item: DocumentItem; done: boolean; onToggle: () => void }) {
  const url = safeUrl(item.issuer?.url);
  const { title, detail } = splitName(documentLabel(item.name));
  return (
    <li className="bg-white px-4 py-4 sm:px-5">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={done}
          aria-label={done ? `${documentLabel(item.name)} 준비 완료 (눌러서 해제)` : `${documentLabel(item.name)} 준비했으면 체크`}
          title={done ? "준비 완료 (눌러서 해제)" : "준비했으면 체크"}
          className="-ml-2 -mt-2 grid h-11 w-10 shrink-0 place-items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300"
        >
          {done ? <Check className="h-5 w-5 text-eligible" strokeWidth={3} aria-hidden /> : <Square className="h-5 w-5 text-slate-400" aria-hidden />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <h3 className="text-wrap-ko flex min-w-0 flex-wrap items-center gap-2 text-[17px] font-bold leading-7">
              <span className={cn(done ? "text-ink-sub line-through" : "text-slate-900")}>{title}</span>
            </h3>
            {url && <span className="shrink-0 leading-7"><TextLink href={url}>발급처</TextLink></span>}
          </div>
          {detail && <ItemFact label="안내">{detail}</ItemFact>}
          {item.kind === "issuer" && item.issuer && (
            <>
              <ItemFact label="발급">{item.issuer.how || `${item.issuer.where} 발급`}</ItemFact>
              {item.issuer.lead_days > 0 && <ItemFact label="소요">약 {item.issuer.lead_days}영업일</ItemFact>}
            </>
          )}
          {item.kind === "self" && <ItemFact label="준비">직접 작성하는 서류예요.</ItemFact>}
          {item.kind === "unknown_issuer" && <ItemFact label="발급">공고 원문에서 발급 방법을 확인해 주세요.</ItemFact>}
          {!done && item.late && (
            <p className="mt-2 flex items-start gap-1.5 text-[13px] font-semibold text-ineligible">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />발급 기간이 남은 기간보다 길어요. 지금 바로 신청해 주세요.
            </p>
          )}
          {!done && !item.late && item.days_until_start === 0 && (
            <p className="mt-2 text-[13px] font-medium text-brand">오늘 발급을 시작해야 마감에 맞출 수 있어요.</p>
          )}
        </div>
      </div>
    </li>
  );
}

function ChecklistSection({ documents, failed, studentId, scholarship, dday }: { documents: DocumentsResult | null; failed: boolean; studentId: string; scholarship: ScholarshipDetail; dday: DdayResult | null }) {
  const navigate = useNavigate();
  const { checked, toggle } = useCheckedDocuments(studentId, scholarship.id);
  const [guide, setGuide] = useState<CompletionGuide | null>(null);
  const [copied, setCopied] = useState(false);
  const items = useMemo(() => sortDocuments((documents?.documents ?? []).filter((d) => !isPlaceholderDocument(d.name))), [documents]);
  const keyOf = useMemo(() => new Map(items.map((item, i) => [item, docKey(item, i)])), [items]);
  const requiredGroups = [
    { label: "필수", items: items.filter((item) => item.required) },
    { label: "선택", items: items.filter((item) => !item.required) },
  ].filter((group) => group.items.length > 0);
  const doneCount = items.filter((item, i) => checked.includes(docKey(item, i))).length;
  const percent = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const app = scholarship.application;
  const submitUrl = safeUrl(app?.submit_url);
  const basisName = documents?.basis === "school" ? "교내" : documents?.basis === "foundation" ? "재단" : null;
  // 필수 서류(필수가 없으면 전체)를 다 체크한 「그 순간」에만 띄운다. 이미 다 체크된 채로 들어오면 띄우지 않는다
  const goalKeys = (items.some((item) => item.required) ? items.filter((item) => item.required) : items).map((item) => docKey(item, items.indexOf(item)));
  const onToggle = async (key: string) => {
    const wasDone = goalKeys.length > 0 && goalKeys.every((k) => checked.includes(k));
    const next = checked.includes(key) ? checked.filter((k) => k !== key) : [...checked, key];
    toggle(key);
    if (wasDone || goalKeys.length === 0 || !goalKeys.every((k) => next.includes(k))) return;
    setGuide(await buildGuide(scholarship, studentId, dday, items.some((item, i) => !item.required && !next.includes(docKey(item, i)))));
  };
  const copyChecklist = async () => {
    try {
      await navigator.clipboard.writeText(checklistText(scholarship.name, documents, checked));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-label="서류 체크리스트와 준비 일정" className="surface flex min-w-0 flex-col gap-[18px] rounded-[18px] p-6">
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTitle>서류 체크리스트</SectionTitle>
          {items.length > 0 && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-sub">
              <span><Count>{doneCount} / {items.length}</Count> 완료</span>
              <span aria-hidden className="h-4 w-px bg-line" />
              <button
                type="button"
                onClick={() => void copyChecklist()}
                className={cn("inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300", copied ? "text-eligible" : "text-slate-600 hover:text-primary")}
              >
                {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                {copied ? "복사했어요" : "체크리스트 복사"}
              </button>
              <span role="status" className="sr-only">{copied ? "체크리스트를 복사했어요." : ""}</span>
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
        <div className="space-y-5">
          {requiredGroups.map(({ label, items: groupItems }) => (
            <div key={label}>
              <h3 className="mb-2 px-4 text-right sm:px-5"><GroupLabel label={label} count={groupItems.length} /></h3>
              <DetailCard className="divide-y divide-slate-100">
                {groupByDate(groupItems).map(({ title, items: group }) => (
                  <div key={title ?? "all"}>
                    {title && (
                      <h4 className="flex items-center gap-1.5 px-4 pt-4 text-[13px] font-bold text-purple-600 sm:px-5">
                        {title !== "미리 준비할 서류" && <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />}{title}
                      </h4>
                    )}
                    <ol className="divide-y divide-slate-100">
                      {group.map((item) => {
                        const key = keyOf.get(item) ?? item.name;
                        return <DocumentStep key={key} item={item} done={checked.includes(key)} onToggle={() => void onToggle(key)} />;
                      })}
                    </ol>
                  </div>
                ))}
              </DetailCard>
            </div>
          ))}
        </div>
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
                  <a href={href} target="_blank" rel="noreferrer" download title={`${form.name} 내려받기`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-brand-line bg-white px-3 text-xs font-semibold text-brand hover:bg-purple-50">
                    <Download className="h-3.5 w-3.5" aria-hidden />{form.name}
                  </a>
                </li>
              ) : null;
            })}
          </ul>
        )}
      </div>
      {guide && (
        <CompletionDialog
          guide={guide}
          onClose={() => setGuide(null)}
          onWrite={(essay) => navigate(`/prepare/write?scholarship_id=${encodeURIComponent(scholarship.id)}${essay != null ? `&essay=${essay}` : ""}`)}
        />
      )}
    </section>
  );
}

/** 완료 팝업 문구에 넣을 정보를 모은다. 지원서 작성 상태는 이 브라우저에 저장된 것만 읽는다 */
async function buildGuide(scholarship: ScholarshipDetail, studentId: string, dday: DdayResult | null, optionalLeft: boolean): Promise<CompletionGuide> {
  const app = scholarship.application;
  const essays = app?.essays ?? [];
  let doc: WritingDoc | null = null;
  try {
    doc = await localWritingStorage.load(studentId, scholarship.id);
  } catch {
    doc = null;
  }
  const emptyEssays = essays.flatMap((e, i) => {
    const essay = doc?.essays[i] ?? EMPTY_ESSAY;
    return essayStatus(essay, e.limit ?? (normalizeLimitInput(essay.limitOverride) || null)) === "empty" ? [i] : [];
  });
  return completionGuide({
    school: dday?.school ?? null,
    foundation: dday?.foundation ?? null,
    rolling: scholarship.rolling ?? false,
    method: app?.method ?? null,
    submitUrl: safeUrl(app?.submit_url),
    email: scholarship.contact_email?.trim() || null,
    sourceUrl: firstSourceUrl(scholarship.source_url),
    essayCount: essays.length,
    emptyEssays,
    writingForms: (app?.forms ?? []).filter((form) => form.feedback_upload).map((form) => form.name),
    optionalLeft,
  });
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
  const limitOf = (i: number) => essays[i]?.limit ?? (normalizeLimitInput(essayOf(i).limitOverride) || null);
  const statuses = essays.map((_, i) => essayStatus(essayOf(i), limitOf(i)));
  const written = statuses.filter((st) => st !== "empty").length;
  const reviewed = statuses.filter((st) => st === "met" || st === "reviewed").length;
  const open = (essay?: number) =>
    navigate(`/prepare/write?scholarship_id=${encodeURIComponent(scholarship.id)}${essay !== undefined ? `&essay=${essay}` : ""}`);

  return (
    <section aria-label="지원서" className="surface flex min-w-0 flex-col gap-4 rounded-[18px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>지원서 준비</SectionTitle>
        {essays.length > 0 && (
          <span className="text-[13px] text-ink-sub">
            문항 {essays.length}개 중 <Count>{written}개</Count> 작성{reviewed > 0 && <> · <Count>{reviewed}개</Count> 완료</>}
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
        <Button size="lg" className="w-fit" onClick={() => open(essays.length > 1 ? undefined : 0)}>
          <PenLine className="h-4 w-4" />{written ? "지원서 이어서 쓰기" : "지원서 작성하기"}
        </Button>
      )}

      {app?.ai_policy && (
        <p className="text-wrap-ko flex items-start gap-2 rounded-xl border border-check-line bg-check-soft px-3.5 py-3 text-[13px] leading-6 text-check">
          <Info className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>AI 활용 규정(공고 원문)</strong> {app.ai_policy}</span>
        </p>
      )}
    </section>
  );
}

/* ---------- 페이지 ---------- */

function checklistText(name: string, documents: DocumentsResult | null, checked: string[]): string {
  const items = sortDocuments((documents?.documents ?? []).filter((d) => !isPlaceholderDocument(d.name)));
  const keyOf = new Map(items.map((item, i) => [item, docKey(item, i)]));
  const lines: string[] = [`# ${name} 서류 체크리스트`];
  for (const [label, group] of [["필수", items.filter((d) => d.required)], ["선택", items.filter((d) => !d.required)]] as const) {
    if (group.length === 0) continue;
    lines.push("", `## ${label} ${group.length}개`);
    for (const { title, items: dated } of groupByDate(group)) {
      if (title) lines.push("", `### ${title}`);
      for (const d of dated) lines.push(`- [${checked.includes(keyOf.get(d) ?? "") ? "x" : " "}] ${documentLabel(d.name)}`);
    }
  }
  return lines.join("\n");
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

  if (!studentId) return null;

  // 공고를 고르지 않고 들어오면 나의 장학금으로 (예전 주소 /prepare 호환)
  if (!scholarshipId) return <Navigate to="/my" replace />;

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
              <ApplyButton scholarshipId={scholarship.id} scholarshipName={scholarship.name} />
              {scholarship.rolling ? (
                <DdayBadge rolling className="h-7 w-[5.25rem] shrink-0 justify-center px-0 py-0 text-xs" />
              ) : deadline ? (
                <span className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-deep px-4 text-white">
                  <span className="font-display text-xl font-bold tabular-nums text-brand-ink">{deadline.closed ? "마감" : deadline.label}</span>
                  <span className="text-[13px] text-purple-100">{deadlineTitle} {formatDeadline(deadline.deadline)}</span>
                </span>
              ) : null}
              <Button variant="outline" className="h-12 rounded-xl border-brand-deep px-4 text-sm font-bold text-brand-deep hover:bg-purple-50" onClick={() => navigate(`/chat?scholarship_id=${encodeURIComponent(scholarshipId)}`)}>
                <MessageCircleQuestion className="h-4 w-4" />AI에게 자격 묻기
              </Button>
            </>}
          />
          {/* 서류 체크리스트 아래에 「지원서 준비」를 이어서 보여 준다. 쓸 문항(본문 문항·첨부 양식)이 없으면 「지원서 준비」는 빼고 체크리스트만 보여 준다 */}
          {needsWriting(scholarship) ? (
            <div className="flex flex-col gap-6">
              <ChecklistSection key={`${studentId}:${scholarship.id}`} documents={documents} failed={documentsFailed} studentId={studentId} scholarship={scholarship} dday={dday} />
              <WritingSummary key={`${studentId}:${scholarship.id}`} scholarship={scholarship} studentId={studentId} />
            </div>
          ) : (
            <ChecklistSection key={`${studentId}:${scholarship.id}`} documents={documents} failed={documentsFailed} studentId={studentId} scholarship={scholarship} dday={dday} />
          )}
        </>
      )}
    </Layout>
  );
}
