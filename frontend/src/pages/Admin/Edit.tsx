import { CheckCircle2, ExternalLink, EyeOff, History, Save, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { adminApi, attachmentUrl, type AdminDetailResponse } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AttachmentsEditor } from "@/components/admin/AttachmentsEditor";
import { ChangeTable } from "@/components/admin/ChangeTable";
import { DateTimeField } from "@/components/admin/DateTimeField";
import { EmailField } from "@/components/admin/EmailField";
import { ExtraNotesEditor } from "@/components/admin/ExtraNotesEditor";
import { Field, INPUT } from "@/components/admin/FormParts";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { DETAIL_GRID, DetailHeader, Section } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { Loading } from "@/components/common/Loading";
import { Button } from "@/components/ui/button";
import { changeLabel, formatStamp } from "@/lib/admin/format";
import { CONDITION_TYPE_LABELS as TYPE_LABELS, boundLabel } from "@/lib/admin/preview";
import {
  conditionLabel,
  diffFields,
  errorMessage,
  fieldsFromScholarship,
  isVisibleToStudents,
  HISTORY_ACTION_LABELS,
  useAdminDetail,
  type EditableFields,
} from "@/lib/admin/store";
import { safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";

const HISTORY_PREVIEW = 3;

export default function AdminEditPage() {
  const { id = "" } = useParams();
  const { detail, setDetail, error, reload } = useAdminDetail(id);
  const [fields, setFields] = useState<EditableFields | null>(null);
  const [flagNote, setFlagNote] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);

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
  const edits = record.history.filter((h) => h.action === "edit" || h.action === "discard");
  const flagReason = record.state === "needs_check" ? record.history.find((h) => h.action === "flag")?.note : null;
  const unsaved = diffFields(savedFields, fields, s);
  // 학생에게 보이는 승인본과 지금 폼의 차이 = 승인하면 바뀌는 내용
  const pendingChanges = diffFields(approvedFields, fields, s);
  const changed = (...keys: (keyof EditableFields)[]) => keys.some((key) => form[key] !== approvedForm[key]);
  const bodyOutdated = Boolean(detail?.manual) && form.notice_text.trim() !== "" && changed("deadline_school", "deadline_foundation") && !changed("notice_text");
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
    void run(() => adminApi.flag(s.id, note), "공고를 숨겼어요. 승인하면 다시 공개돼요.").then((ok) => ok && setFlagNote(null));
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

          <Section title="일정">
            <div className="grid gap-4 sm:grid-cols-2">
              <DateTimeField label="모집 시작" value={fields.recruit_start} onChange={(value) => set("recruit_start", value)} />
              <Field label="발표일"><input type="date" className={INPUT} value={fields.announce_at} onChange={(e) => set("announce_at", e.target.value)} /></Field>
              <DateTimeField label="교내 마감" value={fields.deadline_school} onChange={(value) => set("deadline_school", value)} />
              <DateTimeField label="재단 마감" value={fields.deadline_foundation} onChange={(value) => set("deadline_foundation", value)} />
            </div>
            {bodyOutdated && <p role="status" className="mt-3 text-xs font-semibold text-check">공고 본문의 마감일도 같이 수정해 주세요.</p>}
          </Section>

          <Section title="제출처·문의처">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="제출처 링크"><input type="url" className={INPUT} value={fields.submit_url} onChange={(e) => set("submit_url", e.target.value)} placeholder="https://" /></Field></div>
              <EmailField label="제출·문의 이메일" value={fields.contact_email} onChange={(value) => set("contact_email", value)} />
              <Field label="문의 전화"><input type="tel" className={INPUT} value={fields.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} placeholder="02-000-0000" /></Field>
            </div>
          </Section>

          {detail?.manual && (
            <Section title="공고 본문">
              <textarea className={cn(INPUT, "h-64 py-2 leading-6")} value={fields.notice_text} onChange={(e) => set("notice_text", e.target.value)} aria-label="공고 본문" />
            </Section>
          )}

          <Section title="자격 조건">
            <ol className="space-y-4">
              {(s.conditions ?? []).map((c, i) => (
                <li key={i} className="grid gap-x-4 gap-y-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 md:grid-cols-2">
                  <div className="flex flex-col">
                    <div className="mb-1.5 flex min-h-5 flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-bold text-slate-700">{conditionLabel(s, i)}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">{TYPE_LABELS[c.type]}</span>
                      {boundLabel(c) && <span className="text-slate-500">{boundLabel(c)}</span>}
                    </div>
                    <textarea
                      className={cn(INPUT, "h-auto min-h-10 flex-1 resize-none py-2 leading-6 [field-sizing:content]")}
                      value={fields.conditions[i] ?? ""}
                      onChange={(e) => setCondition(i, c.op === "manual" ? e.target.value : e.target.value.replace(/\n/g, " "))}
                      aria-label={`${conditionLabel(s, i)} 기준값`}
                    />
                  </div>
                  <EvidenceQuote
                    variant="field"
                    quote={c.evidence}
                    file={c.file}
                    page={c.page}
                    href={isVisibleToStudents(record.state) ? attachmentUrl({ id: s.id, attachments: detail?.attachments }, c.file, c.page) : null}
                  />
                  {c.exception && <p className="text-xs text-slate-500 md:col-span-2">예외: {c.exception}</p>}
                </li>
              ))}
            </ol>
          </Section>

          <Section title="기타 확인 사항">
            <ExtraNotesEditor notes={fields.extra_notes} onChange={(notes) => set("extra_notes", notes)} />
          </Section>

          <Section title="첨부파일">
            <AttachmentsEditor scholarshipId={s.id} attachments={detail?.attachments ?? []} onChanged={setDetail} />
          </Section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6.5rem)] lg:flex-col lg:self-start">
          <section className="surface shrink-0 p-5">
            <h2 className="font-bold">검수 처리</h2>
            {flagReason && <p className="text-wrap-ko mt-2 text-xs font-semibold text-check">숨긴 이유: {flagReason}</p>}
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
                <Button variant="outline" className="border-check-line text-check hover:bg-check-soft" onClick={() => setFlagNote("")}><EyeOff className="h-4 w-4" />학생에게 숨기기</Button>
              ) : (
                <div className="rounded-lg border border-check-line bg-check-soft p-3">
                  <label className="text-xs font-bold text-check" htmlFor="flag-note">숨기는 이유</label>
                  <textarea id="flag-note" value={flagNote} onChange={(e) => setFlagNote(e.target.value)} className={cn(INPUT, "mt-1.5 h-20 py-2")} placeholder="예: 재단 마감일이 원문과 다름, 재공고 여부 확인" />
                  <p className="mt-1 text-[11px] text-slate-500">관리자만 보는 메모예요.</p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={handleFlag} disabled={busy || !flagNote.trim()}>숨기기</Button>
                    <Button size="sm" variant="outline" onClick={() => setFlagNote(null)}>닫기</Button>
                  </div>
                </div>
              )}
            </div>
            <p role="status" className={cn("mt-3 min-h-5 text-xs font-semibold", notice?.error ? "text-ineligible" : "text-brand")}>{notice?.text}</p>
          </section>

          <section className="surface shrink-0 p-5">
            <h2 className="font-bold">전후 비교</h2>
            <div className="mt-3 max-h-40 overflow-y-auto">
              {pendingChanges.length === 0 ? <p className="text-sm text-slate-500">승인본과 다른 내용이 없어요.</p> : <ChangeTable changes={pendingChanges} />}
            </div>
          </section>

          <section className="surface flex min-h-0 flex-col p-5">
            <h2 className="flex items-center gap-1.5 font-bold"><History className="h-4 w-4" />수정 내역</h2>
            {edits.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">아직 수정한 내용이 없어요.</p>
            ) : (
              <>
              <ol id="change-history" tabIndex={0} aria-label="수정 내역" className="mt-3 max-h-96 min-h-16 divide-y divide-slate-100 overflow-y-auto pr-1">
                {(showAllHistory ? edits : edits.slice(0, HISTORY_PREVIEW)).map((h, i) => (
                  <li key={h.id ?? `${h.at}-${i}`} className="py-2 text-xs first:pt-0">
                    <p className="flex justify-between gap-2 text-slate-500"><span>{formatStamp(h.at)}</span><span className="font-semibold">{h.by}</span></p>
                    {h.changes.length === 0 ? <p className="text-sm font-bold">{HISTORY_ACTION_LABELS[h.action]}</p> : (
                      <details>
                        <summary className="cursor-pointer text-sm font-bold hover:text-brand">{changeLabel(h.changes[0].label)}{h.changes.length > 1 ? ` 외 ${h.changes.length - 1}건` : ""}</summary>
                        <div className="mt-1.5"><ChangeTable changes={h.changes} compact /></div>
                      </details>
                    )}
                  </li>
                ))}
              </ol>
              {edits.length > HISTORY_PREVIEW && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 w-full shrink-0"
                  aria-expanded={showAllHistory}
                  aria-controls="change-history"
                  onClick={() => setShowAllHistory((open) => !open)}
                >
                  {showAllHistory ? "수정 내역 접기" : `수정 내역 더보기 (${edits.length - HISTORY_PREVIEW}건)`}
                  <span aria-hidden className="toggle-icon" />
                </Button>
              )}
              </>
            )}
          </section>
        </aside>
      </div>
    </AdminLayout>
  );
}
