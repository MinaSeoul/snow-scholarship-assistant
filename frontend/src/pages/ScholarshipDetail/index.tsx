import { ArrowLeft, CheckCircle2, ClipboardList, CircleAlert, CircleMinus, CircleX, Clock, Download, ExternalLink, FileText, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ApiError,
  attachmentUrl,
  scholarshipApi,
  type ConditionReason,
  type DdayResult,
  type DocumentItem,
  type DocumentsResult,
  type JudgeResult,
  type ScholarshipDetail,
} from "@/api/client";
import { DdayBadge } from "@/components/common/DdayBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { CheckItemsBadge } from "@/components/common/CheckItemsBadge";
import { AutoClearedBadge } from "@/components/common/AutoClearedBadge";
import { SelfConfirmedBadge } from "@/components/common/SelfConfirmedBadge";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { AttachmentLinks, ContactLinks, ExtraNotesSection } from "@/components/common/NoticeExtras";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ScrapButton } from "@/components/common/ScrapButton";
import { ApplyButton } from "@/components/common/ApplyButton";
import { PostAwardSection } from "@/components/common/PostAwardSection";
import { AlertToggle } from "@/components/common/AlertToggle";
import { LastVerifiedNote } from "@/components/common/ReviewFreshness";
import { Button } from "@/components/ui/button";
import { FIELD_LABELS, type ScholarshipStatus } from "@/lib/constants";
import { formatDeadline, formatMonthDay, isPlaceholderDocument, safeUrl } from "@/lib/format";
import { checkProgress, readChecks, writeChecks } from "@/lib/selfCheck";
import { cn } from "@/lib/utils";
import { useStudent } from "@/hooks/useStudent";

const STATUS_MESSAGES: Record<ScholarshipStatus, string> = {
  eligible: "확인된 조건을 기준으로 모든 자격 조건을 충족해요.",
  needs_check: "아직 확인하지 못한 정보가 있어요. 아래 항목을 확인해 주세요.",
  ineligible: "충족하지 못한 조건이 있어요. 아래에서 이유를 확인해 주세요.",
};

const RESULT_STYLES = {
  met: { label: "충족", icon: CheckCircle2, box: "border-eligible-line bg-eligible-soft/50", text: "text-eligible", hint: null },
  unmet: { label: "미충족", icon: CircleX, box: "border-ineligible-line bg-ineligible-soft/50", text: "text-ineligible", hint: null },
  missing: {
    label: "정보 필요", icon: CircleAlert, box: "border-check-line bg-check-soft/50", text: "text-check",
    hint: "내 정보를 입력하면 정확히 확인할 수 있어요.",
  },
  manual: {
    label: "직접 확인", icon: CircleAlert, box: "border-check-line bg-check-soft/50", text: "text-check",
    hint: "공고 원문을 직접 확인해 주세요.",
  },
} as const;

const WAIVED_STYLE = {
  label: "판정 제외", icon: CircleMinus, box: "border-slate-200 bg-slate-50", text: "text-slate-500",
  hint: null,
} as const;

/** 정보 부족·직접 확인 조건을 학생이 체크했을 때 (충족 칸과 같은 색, 판정 결과는 그대로) */
const SELF_CHECKED_STYLE = {
  label: "본인 확인", icon: CheckCircle2, box: RESULT_STYLES.met.box, text: RESULT_STYLES.met.text, hint: null,
} as const;

const REASON_ORDER: Record<ConditionReason["result"], number> = { unmet: 0, missing: 1, manual: 2, met: 3 };

function sortReasons(reasons: ConditionReason[]): ConditionReason[] {
  const rank = (r: ConditionReason) => (r.type === "preferred" ? 5 : r.waived ? 4 : REASON_ORDER[r.result]);
  return reasons.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(({ r }) => r);
}

/** 교내장학 공통 조건(대전제) 줄: 서버가 evidence.source_id를 "prerequisite:"로 표시한다 */
function isPrerequisite(r: ConditionReason): boolean {
  const sourceId = (r.evidence as { source_id?: string | null } | null | undefined)?.source_id;
  return typeof sourceId === "string" && sourceId.startsWith("prerequisite:");
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "정보 없음";
  if (typeof value === "boolean") return value ? "예" : "아니요";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

interface SelfCheck {
  checked: boolean;
  onToggle: (checked: boolean) => void;
}

function ConditionRow({ condition, scholarship, selfCheck }: { condition: ConditionReason; scholarship: ScholarshipDetail; selfCheck?: SelfCheck }) {
  const style = condition.waived ? WAIVED_STYLE : selfCheck?.checked ? SELF_CHECKED_STYLE : RESULT_STYLES[condition.result];
  const Icon = style.icon;
  return (
    <li className={cn("rounded-xl border p-4", style.box)}>
      <div className="flex flex-wrap items-center gap-2">
        <Icon className={cn("h-5 w-5", style.text)} />
        <h3 className="text-wrap-ko min-w-0 font-bold text-slate-900">{condition.label.replace(/\s*\(대전제\)$/, "")}</h3>
        <span className={cn("rounded-full bg-white px-2 py-0.5 text-xs font-bold", style.text)}>{style.label}</span>
        {condition.waived && (
          <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-500">
            이 조건 결과: {RESULT_STYLES[condition.result].label}
          </span>
        )}
        {condition.type === "preferred" && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-500">우대</span>}
        {condition.type === "exclude" && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-500">제외 조건</span>}
      </div>
      {!(condition.operator === "manual" && condition.actual == null) && (
        <p className="text-wrap-ko mt-2 text-sm text-slate-700">{condition.message}</p>
      )}
      {style.hint && <p className={cn("mt-1 text-xs font-semibold", style.text)}>{style.hint}</p>}
      {!(condition.operator === "manual" && condition.actual == null) && (
        <dl className="text-wrap-ko mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
          {condition.operator !== "manual" && (
            <div className="flex gap-1">
              <dt className="font-semibold">{isPrerequisite(condition) ? "규정 기준" : "공고 기준"}</dt>
              <dd>{formatValue(condition.required)}</dd>
            </div>
          )}
          <div className="flex gap-1">
            <dt className="font-semibold">내 정보</dt>
            <dd>{formatValue(condition.actual)}</dd>
          </div>
        </dl>
      )}
      {condition.evidence && (
        <div className="mt-3">
          <EvidenceQuote quote={condition.evidence.quote} source={isPrerequisite(condition) ? null : condition.evidence.source_id} title={isPrerequisite(condition) ? "규정 근거" : undefined} file={condition.evidence.file} page={condition.evidence.page} href={attachmentUrl(scholarship, condition.evidence.file, condition.evidence.page)} />
        </div>
      )}
      {selfCheck && (
        <label
          className={cn(
            "mt-3 flex w-fit cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold transition-colors",
            selfCheck.checked ? "border-eligible-line bg-white text-eligible" :"border-check-line bg-white text-slate-700 hover:bg-check-soft",
          )}
        >
          <input
            type="checkbox"
            checked={selfCheck.checked}
            onChange={(event) => selfCheck.onToggle(event.target.checked)}
            className="h-4 w-4 accent-eligible"
          />
          {condition.type === "exclude" ? "확인했어요: 이 조건에 해당하지 않아요" : "확인했어요: 이 조건을 충족해요"}
        </label>
      )}
    </li>
  );
}

function DeadlineCard({ title, info }: { title: string; info: NonNullable<DdayResult["school"]> }) {
  const shown = info.deadline.includes("T23:59") ? info.deadline.slice(0, 10) : formatDeadline(info.deadline);
  return (
    <div className="surface flex items-center gap-4 p-4">
      <DdayBadge label={info.label} deadline={info.deadline} isClosed={info.closed} className="h-12 min-w-20" />
      <div>
        <p className="text-sm font-bold text-slate-900">{title}</p>
        <p className="text-xs text-slate-500">{shown}</p>
      </div>
    </div>
  );
}

function firstSourceUrl(url: string | null | undefined): string | null {
  return safeUrl(url?.split(" | ")[0].trim());
}

function DocumentRow({ item }: { item: DocumentItem }) {
  const url = safeUrl(item.issuer?.url);
  return (
    <li className="surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <FileText className="h-5 w-5 text-slate-400" />
        <h3 className="text-wrap-ko min-w-0 font-bold text-slate-900">{item.name}</h3>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-bold",
            item.required ? "bg-brand-soft text-brand" : "bg-slate-100 text-slate-500",
          )}
        >
          {item.required ? "필수" : "선택"}
        </span>
      </div>

      {item.kind === "self" && <p className="mt-2 text-sm text-slate-600">직접 준비하는 서류예요.</p>}
      {item.kind === "unknown_issuer" && (
        <p className="mt-2 text-sm text-slate-600">발급처 정보를 준비 중이에요. 공고 원문에서 발급 방법을 확인해 주세요.</p>
      )}
      {item.kind === "issuer" && item.issuer && (
        <div className="mt-2 grid gap-1 text-sm text-slate-700">
          <p>
            <span className="font-semibold">{item.issuer.where} 발급</span>
            {item.issuer.how && ` · ${item.issuer.how}`}
            {item.issuer.lead_days > 0 && ` · 발급에 영업일 ${item.issuer.lead_days}일이 걸려요`}
          </p>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 font-semibold text-brand hover:underline"
            >
              발급처 열기
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}

      {item.start_by && (
        <p
          className={cn(
            "mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
            item.late ? "bg-ineligible-soft text-ineligible" : "bg-brand-soft text-brand-deep",
          )}
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" />
          {item.late ? (
            <span>
              발급 소요 기간이 남은 기간보다 길어요. 늦어도 {formatMonthDay(item.start_by)}에는 시작했어야 해요. 지금 바로 신청해 주세요.
            </span>
          ) : item.days_until_start === 0 ? (
            <span>오늘({formatMonthDay(item.start_by)}) 발급을 시작해야 마감에 맞출 수 있어요.</span>
          ) : (
            <span>
              늦어도 {formatMonthDay(item.start_by)}까지 발급을 시작해 주세요 ({item.days_until_start}일 남음).
            </span>
          )}
        </p>
      )}
    </li>
  );
}

function DocumentsSection({ documents, failed }: { documents: DocumentsResult | null; failed: boolean }) {
  const note = (text: string) => (
    <div className="surface flex items-start gap-3 p-4 text-sm text-slate-600">
      <FileText className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
      <p>{text}</p>
    </div>
  );
  if (failed || !documents) return note("제출 서류 정보를 불러오지 못했어요. 공고 원문에서 직접 확인해 주세요.");
  const shownDocuments = documents.documents.filter((d) => !isPlaceholderDocument(d.name));
  if (shownDocuments.length === 0) return note("이 공고에는 제출 서류 정보가 아직 없어요. 공고 원문에서 직접 확인해 주세요.");

  const basisName = documents.basis === "school" ? "교내" : documents.basis === "foundation" ? "재단" : null;
  return (
    <>
      <p className="mb-3 text-xs text-slate-500">
        {documents.closed
          ? "마감이 지나 준비 일정은 표시하지 않아요."
          : basisName && documents.basis_deadline
            ? `${basisName} 마감(${formatDeadline(documents.basis_deadline)}) 기준으로 발급 시작일을 계산했어요. 주말과 공휴일은 건너뛰어요.`
            : "마감일 정보가 없어 준비 일정은 계산하지 않았어요."}
      </p>
      <ul className="grid gap-3">
        {shownDocuments.map((item, index) => (
          <DocumentRow key={`${item.name}-${index}`} item={item} />
        ))}
      </ul>
    </>
  );
}

export default function ScholarshipDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const [judge, setJudge] = useState<JudgeResult | null>(null);
  const [dday, setDday] = useState<DdayResult | null>(null);
  const [documents, setDocuments] = useState<DocumentsResult | null>(null);
  const [scholarship, setScholarship] = useState<ScholarshipDetail | null>(null);
  const [documentsFailed, setDocumentsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 서버가 404: 없는 공고이거나 장학팀이 숨긴(미검수·확인 필요) 공고 */
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!studentId || !id) return;
    setLoading(true);
    setError(null);
    setHidden(false);
    try {
      // 서류 정보가 실패해도 판정과 마감은 보여 준다.
      const documentsRequest = scholarshipApi.documents(id).then(
        (value) => ({ value, failed: false }),
        () => ({ value: null, failed: true }),
      );
      const [j, d, docs, scholarshipDetail] = await Promise.all([scholarshipApi.judge(studentId, id), scholarshipApi.dday(id), documentsRequest, scholarshipApi.get(id)]);
      setJudge(j);
      setDday(d);
      setDocuments(docs.value);
      setDocumentsFailed(docs.failed);
      setScholarship(scholarshipDetail);
    } catch (e) {
      setJudge(null);
      setDday(null);
      setDocuments(null);
      setScholarship(null);
      setHidden(e instanceof ApiError && e.status === 404);
      setError(e instanceof ApiError ? e.message : "장학금 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [studentId, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // 본인 확인 체크 (이 브라우저에 학생·공고별로 저장, 판정 상태는 그대로)
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (studentId && id) setChecked(readChecks(studentId, id));
  }, [studentId, id]);

  const selfCheck = useMemo(() => {
    if (!judge || judge.status !== "needs_check") return null;
    const progress = checkProgress(judge.check_items ?? [], checked);
    // reasons와 check_items는 같은 순서로 대응한다 (판정 제외·우대 빼고 정보 부족·직접 확인만)
    const targets = (judge.reasons ?? []).filter(
      (r) => !r.waived && r.type !== "preferred" && (r.result === "missing" || r.result === "manual"),
    );
    if (targets.length !== progress.keys.length) return null;
    const keyOf = new Map(targets.map((reason, index) => [reason, progress.keys[index]]));
    return { progress, keyOf };
  }, [judge, checked]);

  const toggleCheck = useCallback(
    (key: string, value: boolean) => {
      if (!studentId || !id || !selfCheck) return;
      const current = new Set(selfCheck.progress.keys);
      const next = new Set([...checked].filter((k) => current.has(k)));
      if (value) next.add(key);
      else next.delete(key);
      setChecked(next);
      writeChecks(studentId, id, next);
    },
    [studentId, id, selfCheck, checked],
  );

  const back = (
    <Link to="/scholarships" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
      <ArrowLeft className="h-4 w-4" />
      맞춤 리스트로
    </Link>
  );

  if (loading) return <Layout>{back}<Loading label="판정 결과를 불러오고 있어요." /></Layout>;
  if (hidden) {
    return (
      <Layout>
        {back}
        <EmptyState
          title="지금은 볼 수 없는 공고예요"
          description="장학팀이 공고 내용을 다시 확인하고 있거나 내려간 공고예요. 확인이 끝나면 다시 나타나요."
        />
      </Layout>
    );
  }
  if (error || !judge || !dday || !scholarship) {
    return (
      <Layout>
        {back}
        <EmptyState
          title="장학금 정보를 불러오지 못했어요"
          description={error ?? "잠시 후 다시 시도해 주세요."}
          actionLabel="다시 불러오기"
          onAction={() => void load()}
        />
      </Layout>
    );
  }

  const status = judge.status as ScholarshipStatus;
  const selfConfirmed = selfCheck?.progress.complete ?? false;
  const remaining = selfCheck ? selfCheck.progress.total - selfCheck.progress.done : judge.summary.to_check;
  return (
    <Layout>
      {back}
      <PageTitle
        eyebrow="SCHOLARSHIP DETAIL"
        title={judge.scholarship_name ?? judge.scholarship_id}
        action={
          <>
            <AlertToggle scholarshipId={judge.scholarship_id} />
            <ScrapButton scholarshipId={judge.scholarship_id} variant="label" />
            <ApplyButton scholarshipId={judge.scholarship_id} />
          </>
        }
      />
      <section aria-label="판정 요약" className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={status} className="text-sm" />
          {status === "needs_check" && judge.summary.auto_cleared && <AutoClearedBadge />}
          {selfConfirmed ? <SelfConfirmedBadge /> : status === "needs_check" && <CheckItemsBadge count={remaining} />}
          <span className="text-sm text-slate-600">
            {selfConfirmed
              ? "확인할 정보를 모두 본인이 확인했어요. 지원 전에 공고 원문으로 한 번 더 확인해 주세요."
              : STATUS_MESSAGES[status]}
          </span>
        </div>
        <dl className="text-wrap-ko mt-4 grid gap-2 rounded-xl border bg-white p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-bold text-slate-500">기관 · 유형</dt><dd className="mt-1 font-semibold">{scholarship.organization} · {scholarship.category}</dd></div>
          <div><dt className="text-xs font-bold text-slate-500">지원 금액</dt><dd className="mt-1 font-semibold">{scholarship.amount || "공고 확인 필요"}</dd></div>
          <div><dt className="text-xs font-bold text-slate-500">선발 규모</dt><dd className="mt-1 font-semibold">{scholarship.quota || "공고 확인 필요"}</dd></div>
          <div><dt className="text-xs font-bold text-slate-500">추천서</dt><dd className="mt-1 font-semibold">{scholarship.application?.recommendation?.required ? `필요${scholarship.application.recommendation.from ? ` · ${scholarship.application.recommendation.from}` : ""}` : scholarship.application?.recommendation?.required === false ? "필요 없음" : "공고 확인 필요"}</dd></div>
          <ContactLinks scholarship={scholarship} />
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          {firstSourceUrl(scholarship.source_url) ? (
            <a href={firstSourceUrl(scholarship.source_url) ?? undefined} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-primary hover:underline">공고 원문 보기 <ExternalLink className="h-4 w-4" /></a>
          ) : !scholarship.notice_text && (scholarship.attachments ?? []).length === 0 && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">원문 없음, CSV 기준</span>
          )}
        </div>
        <AttachmentLinks scholarship={scholarship} className="mt-3" />
        <div className="mt-2"><LastVerifiedNote scholarship={scholarship} /></div>
      </section>

      {scholarship.notice_text && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-extrabold">공고 내용</h2>
          <p className="surface text-wrap-ko whitespace-pre-line break-words p-4 text-sm leading-7 text-slate-700">{scholarship.notice_text}</p>
        </section>
      )}

      {(dday.school || dday.foundation) && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-extrabold">마감 일정</h2>
          <div className="grid gap-3">
            {dday.school && <DeadlineCard title="교내 마감" info={dday.school} />}
            {dday.foundation && <DeadlineCard title="재단 마감" info={dday.foundation} />}
          </div>
        </section>
      )}

      <section className="mb-8">
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="text-lg font-extrabold">자격 조건 판정</h2>
          <span className="text-xs text-slate-500">
            {judge.summary.total - judge.summary.waived}개 중 {judge.summary.met}개 충족
            {judge.summary.missing > 0 && ` · ${judge.summary.missing}개 정보 필요`}
            {judge.summary.manual > 0 && ` · ${judge.summary.manual}개 직접 확인`}
            {judge.summary.unmet > 0 && ` · ${judge.summary.unmet}개 미충족`}
            {judge.summary.waived > 0 && ` · ${judge.summary.waived}개 판정 제외(택일)`}
          </span>
        </div>
        {selfCheck && (
          <p className="mb-3 rounded-lg bg-check-soft px-3 py-2 text-xs text-check">
            확인할 정보 {selfCheck.progress.total}개 중 {selfCheck.progress.done}개를 본인이 확인했어요. 공고 원문을 보고 해당하는 항목을 체크해 주세요.
            모두 체크하면 "본인 확인 완료"로 표시돼요. 체크는 이 브라우저에 저장되고, 다시 눌러 풀 수 있어요.
          </p>
        )}
        <ul className="grid gap-3">
          {sortReasons(judge.reasons ?? []).map((condition, index) => {
            const key = selfCheck?.keyOf.get(condition);
            return (
              <ConditionRow
                key={`${condition.field}-${condition.label}-${index}`}
                condition={condition}
                scholarship={scholarship}
                selfCheck={key ? { checked: checked.has(key), onToggle: (value) => toggleCheck(key, value) } : undefined}
              />
            );
          })}
        </ul>
        {(judge.missing_fields ?? []).length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            입력이 필요한 정보: {(judge.missing_fields ?? []).map((f) => FIELD_LABELS[f] ?? f).join(", ")}
          </p>
        )}
      </section>

      <ExtraNotesSection notes={scholarship.extra_notes} className="mb-8" />

      <PostAwardSection scholarship={scholarship} className="mb-8" />

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-extrabold">제출 서류</h2>
        <DocumentsSection documents={documents} failed={documentsFailed} />
      </section>

      {scholarship.application?.forms && scholarship.application.forms.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-extrabold">지원 양식</h2>
          <ul className="grid gap-3">
            {scholarship.application.forms.map((form, index) => {
              const href = safeUrl(form.download_url) ?? attachmentUrl(scholarship, form.raw_file, null, true);
              return (
                <li key={`${form.name}-${index}`} className="surface flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0"><p className="text-wrap-ko font-bold text-slate-900">{form.name}</p><p className="mt-1 text-xs text-slate-500">{form.required ? "필수 양식" : "선택 양식"}</p></div>
                  {href ? <Button asChild size="sm" variant="outline"><a href={href} target="_blank" rel="noreferrer"><Download className="h-4 w-4" />양식 다운로드</a></Button> : <span className="text-xs text-slate-500">공고 원문에서 확인</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-3">
        <Button onClick={() => navigate(`/chat?scholarship_id=${encodeURIComponent(judge.scholarship_id)}`)}>
          <MessageCircle className="h-4 w-4" />
          AI에게 자세히 묻기
        </Button>
        <Button variant="outline" onClick={() => navigate(`/prepare?scholarship_id=${encodeURIComponent(judge.scholarship_id)}`)}>
          <ClipboardList className="h-4 w-4" />
          지원 준비하기
        </Button>
        <Button variant="outline" onClick={() => navigate("/scholarships")}>
          리스트로 돌아가기
        </Button>
      </div>

      <p className="mt-6 text-xs text-slate-400">
        자격 판정은 공고 조건과 가상 포털 정보를 코드로 비교한 결과이며, 지원 전 공고 원문을 꼭 확인해 주세요.
      </p>
    </Layout>
  );
}
