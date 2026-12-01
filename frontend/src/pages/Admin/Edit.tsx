import { CheckCircle2, CircleAlert, ExternalLink, History, Save, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { adminApi, scholarshipFileUrl, type AdminDetailResponse } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ChangeTable } from "@/components/admin/ChangeTable";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { DETAIL_GRID, DetailHeader, Section } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { Loading } from "@/components/common/Loading";
import { Button } from "@/components/ui/button";
import { formatStamp } from "@/lib/admin/format";
import { CONDITION_TYPE_LABELS as TYPE_LABELS, OP_LABELS } from "@/lib/admin/preview";
import {
  conditionLabel,
  diffFields,
  errorMessage,
  fieldsFromScholarship,
  HISTORY_ACTION_LABELS,
  REVIEW_STATE_HINTS,
  useAdminDetail,
  type EditableFields,
} from "@/lib/admin/store";
import { safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";


const INPUT = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export default function AdminEditPage() {
  const { id = "" } = useParams();
  const { detail, setDetail, error, reload } = useAdminDetail(id);
  const [fields, setFields] = useState<EditableFields | null>(null);
  const [flagNote, setFlagNote] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const scholarship = detail?.scholarship ?? null;
  const record = detail?.record ?? null;
  const base = useMemo(() => (scholarship ? fieldsFromScholarship(scholarship) : null), [scholarship]);
  const approvedFields = record?.approved ?? base;
  const savedFields = record?.draft ?? approvedFields;

  // 처음 열 때, 그리고 저장·승인·취소로 저장본이 바뀔 때 폼을 저장본으로 맞춘다
  const savedKey = JSON.stringify(savedFields);
  useEffect(() => {
    if (savedFields) setFields(savedFields);
  }, [savedKey]);

  if (error) return <AdminLayout><EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void reload()} /></AdminLayout>;
  if (!scholarship || !record || !fields || !approvedFields || !savedFields) return <AdminLayout><Loading label="공고를 불러오고 있어요." /></AdminLayout>;

  const s = scholarship;
  const form: EditableFields = fields;
  const approvedForm: EditableFields = approvedFields;
  const unsaved = diffFields(savedFields, fields, s);
  // 학생에게 보이는 승인본과 지금 폼의 차이 = 승인하면 바뀌는 내용
  const pendingChanges = diffFields(approvedFields, fields, s);
  const set = <K extends keyof EditableFields>(key: K, value: EditableFields[K]) => setFields({ ...form, [key]: value });
  const setCondition = (index: number, value: string) => set("conditions", form.conditions.map((v, i) => (i === index ? value : v)));
  const flash = (text: string, isError = false) => {
    setNotice({ text, error: isError });
    if (!isError) window.setTimeout(() => setNotice(null), 4000);
  };

  /** 서버에 보내고 응답으로 화면을 바꾼다. 실패하면 서버가 준 이유를 보여 준다 (값 오류 422 등) */
  async function run(action: () => Promise<AdminDetailResponse | null>, success: string) {
    setBusy(true);
    setNotice(null);
    try {
      const next = await action();
      if (next) setDetail(next);
      flash(success);
      return true;
    } catch (e) {
      flash(errorMessage(e, "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요."), true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function handleSave() {
    void (async () => {
      setBusy(true);
      setNotice(null);
      try {
        const res = await adminApi.saveDraft(s.id, form);
        setDetail(res);
        flash(res.changed ? "수정본을 저장했어요. 승인하면 학생 화면에 반영돼요." : "바뀐 내용이 없어요.");
      } catch (e) {
        flash(errorMessage(e, "수정본을 저장하지 못했어요."), true);
      } finally {
        setBusy(false);
      }
    })();
  }
  function handleApprove() {
    void run(async () => {
      if (unsaved.length > 0) await adminApi.saveDraft(s.id, form);
      return adminApi.approve(s.id);
    }, "승인했어요. 학생 화면·판정·챗봇에 이 내용이 바로 반영돼요.");
  }
  function handleFlag() {
    const note = flagNote?.trim();
    if (!note) return;
    void run(() => adminApi.flag(s.id, note), "확인 필요로 표시했어요. 학생 화면에서 숨겨요.").then((ok) => ok && setFlagNote(null));
  }
  function handleDiscard() {
    if (!record?.draft) {
      setFields(approvedForm);
      return;
    }
    void run(() => adminApi.discard(s.id), "수정본을 버리고 승인본으로 되돌렸어요.");
  }

  const sourceUrl = safeUrl((s.source_url ?? "").split(" | ")[0]?.trim());

  return (
    <AdminLayout>
      <DetailHeader
        backTo="/admin"
        backLabel="검수 대기열"
        eyebrow={`ADMIN · ${s.id}`}
        title={fields.name || s.name}
        meta={
          <>
            <ReviewStateBadge state={record.state} />
            <span>장학팀 마지막 확인 <b className="font-semibold text-slate-700">{formatStamp(record.last_verified_at)}</b></span>
          </>
        }
        links={
          <>
            {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-primary hover:underline">공고 원문 보기 <ExternalLink className="h-4 w-4" /></a>}
            {(s.raw_files ?? []).map((file) => (
              <a key={file} href={scholarshipFileUrl(s.id, file)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:underline">
                {file.split("/").pop()} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ))}
          </>
        }
      />

      <div className={DETAIL_GRID}>
        <div className="space-y-5">
          <Section title="기본 정보">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="공고명"><input className={INPUT} value={fields.name} onChange={(e) => set("name", e.target.value)} /></Field></div>
              <Field label="기관"><input className={INPUT} value={fields.organization} onChange={(e) => set("organization", e.target.value)} /></Field>
              <Field label="선발 규모"><input className={INPUT} value={fields.quota} onChange={(e) => set("quota", e.target.value)} /></Field>
              <div className="sm:col-span-2"><Field label="지원 금액"><input className={INPUT} value={fields.amount} onChange={(e) => set("amount", e.target.value)} /></Field></div>
            </div>
          </Section>

          <Section title="일정" description="기간 연장·재공고로 날짜가 바뀌면 여기서 고친 뒤 승인하세요. 한국 시간 기준이에요.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="모집 시작"><input type="datetime-local" className={INPUT} value={fields.recruit_start} onChange={(e) => set("recruit_start", e.target.value)} /></Field>
              <Field label="발표일"><input type="date" className={INPUT} value={fields.announce_at} onChange={(e) => set("announce_at", e.target.value)} /></Field>
              <Field label="교내 마감" hint="교내 추천이 필요한 외부 장학 포함"><input type="datetime-local" className={INPUT} value={fields.deadline_school} onChange={(e) => set("deadline_school", e.target.value)} /></Field>
              <Field label="재단 마감"><input type="datetime-local" className={INPUT} value={fields.deadline_foundation} onChange={(e) => set("deadline_foundation", e.target.value)} /></Field>
            </div>
          </Section>

          <Section title="제출처·문의처" description="문의 이메일·전화는 저장만 되고, 공고 모델에 필드가 생기기 전까지 학생 화면에는 보이지 않아요. 제출처 링크는 http(s)://로 시작해야 해요.">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="제출처 링크"><input type="url" className={INPUT} value={fields.submit_url} onChange={(e) => set("submit_url", e.target.value)} placeholder="https://" /></Field></div>
              <Field label="문의 이메일"><input type="email" className={INPUT} value={fields.contact_email} onChange={(e) => set("contact_email", e.target.value)} placeholder="scholarship@example.ac.kr" /></Field>
              <Field label="문의 전화"><input type="tel" className={INPUT} value={fields.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} placeholder="02-000-0000" /></Field>
            </div>
          </Section>

          <Section title="자격 조건" description="왼쪽 기준값을 오른쪽 원문 구절과 비교해 확인하세요. 목록은 쉼표로 구분해요. 기준값만 고칠 수 있고, 숫자 조건에는 숫자를 적어야 해요.">
            <ol className="space-y-4">
              {(s.conditions ?? []).map((c, i) => (
                <li key={i} className="grid gap-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 md:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-bold text-slate-700">{conditionLabel(s, i)}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">{TYPE_LABELS[c.type]}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">{c.judgeable ? "자동" : "직접 확인"}</span>
                      <span className="text-slate-500">{OP_LABELS[c.op] ?? c.op}{c.unit ? ` · ${c.unit}` : ""}</span>
                    </div>
                    {c.op === "manual" || String(fields.conditions[i] ?? "").length > 40 ? (
                      <textarea
                        className={cn(INPUT, "h-auto min-h-20 py-2 leading-6")}
                        value={fields.conditions[i] ?? ""}
                        onChange={(e) => setCondition(i, e.target.value)}
                        aria-label={`${conditionLabel(s, i)} 기준값`}
                      />
                    ) : (
                      <input className={INPUT} value={fields.conditions[i] ?? ""} onChange={(e) => setCondition(i, e.target.value)} aria-label={`${conditionLabel(s, i)} 기준값`} />
                    )}
                    {c.exception && <p className="mt-1.5 text-xs text-slate-500">예외: {c.exception}</p>}
                  </div>
                  <EvidenceQuote
                    quote={c.evidence}
                    file={c.file}
                    page={c.page}
                    href={c.file ? scholarshipFileUrl(s.id, c.file, c.page) : null}
                  />
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <section className="surface p-5">
            <h2 className="font-bold">검수 처리</h2>
            <p className="mt-1 text-xs text-slate-500">{REVIEW_STATE_HINTS[record.state]}</p>
            {unsaved.length > 0 && <p className="mt-2 text-xs font-semibold text-check">저장하지 않은 수정 {unsaved.length}건</p>}
            <div className="mt-4 grid gap-2">
              <Button onClick={handleApprove} disabled={busy}><CheckCircle2 className="h-4 w-4" />승인하고 학생 화면에 반영</Button>
              <Button variant="outline" onClick={handleSave} disabled={busy || unsaved.length === 0}><Save className="h-4 w-4" />승인 전 수정본 저장</Button>
              {(record.draft || unsaved.length > 0) && (
                <Button variant="ghost" onClick={handleDiscard} disabled={busy}>
                  <Undo2 className="h-4 w-4" />수정 취소 (승인본으로 되돌리기)
                </Button>
              )}
              {flagNote === null ? (
                <Button variant="ghost" className="text-check" onClick={() => setFlagNote("")}><CircleAlert className="h-4 w-4" />확인 필요로 표시</Button>
              ) : (
                <div className="rounded-lg border border-check-line bg-check-soft p-3">
                  <label className="text-xs font-bold text-check" htmlFor="flag-note">무엇을 확인해야 하나요?</label>
                  <textarea id="flag-note" value={flagNote} onChange={(e) => setFlagNote(e.target.value)} className={cn(INPUT, "mt-1.5 h-20 py-2")} placeholder="예: 재단 마감일이 원문과 다름, 재공고 여부 확인" />
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={handleFlag} disabled={busy || !flagNote.trim()}>표시하고 숨기기</Button>
                    <Button size="sm" variant="outline" onClick={() => setFlagNote(null)}>닫기</Button>
                  </div>
                </div>
              )}
            </div>
            <p role="status" className={cn("mt-3 min-h-5 text-xs font-semibold", notice?.error ? "text-ineligible" : "text-brand")}>{notice?.text}</p>
          </section>

          <section className="surface p-5">
            <h2 className="font-bold">전후 비교</h2>
            <p className="mt-1 text-xs text-slate-500">학생에게 보이는 승인본 → 지금 수정한 내용</p>
            <div className="mt-3">
              {pendingChanges.length === 0 ? <p className="text-sm text-slate-500">승인본과 다른 내용이 없어요.</p> : <ChangeTable changes={pendingChanges} />}
            </div>
          </section>

          <section className="surface p-5">
            <h2 className="flex items-center gap-1.5 font-bold"><History className="h-4 w-4" />변경 이력</h2>
            {record.history.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                아직 이 화면에서 처리한 기록이 없어요.{s.review?.reviewer ? ` (최초 검수: ${s.review.reviewer}, ${formatStamp(s.review.reviewed_at)})` : ""}
              </p>
            ) : (
              <ol className="mt-3 space-y-4">
                {record.history.map((h, i) => (
                  <li key={h.id ?? `${h.at}-${i}`} className="border-l-2 border-slate-200 pl-3">
                    <p className="text-xs text-slate-500">{formatStamp(h.at)} · {h.by}</p>
                    <p className="text-sm font-bold">{HISTORY_ACTION_LABELS[h.action]}{h.changes.length > 0 ? ` · ${h.changes.length}건` : ""}</p>
                    {h.note && <p className="text-wrap-ko mt-0.5 text-xs text-slate-600">{h.note}</p>}
                    {h.changes.length > 0 && <div className="mt-2"><ChangeTable changes={h.changes} compact /></div>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </AdminLayout>
  );
}
