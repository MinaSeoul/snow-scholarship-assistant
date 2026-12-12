import { SectionTitle } from "@/components/common/SectionTitle";
import { CheckCircle2, Download, ExternalLink, EyeOff, History, Save, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { adminApi, attachmentUrl, type AdminDetailResponse } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AttachmentsEditor } from "@/components/admin/AttachmentsEditor";
import { ChangeTable } from "@/components/admin/ChangeTable";
import { ConditionInput } from "@/components/admin/ConditionInput";
import { DateTimeField } from "@/components/admin/DateTimeField";
import { EmailField } from "@/components/admin/EmailField";
import { ExtraNotesEditor } from "@/components/admin/ExtraNotesEditor";
import { PostAwardEditor } from "@/components/admin/PostAwardEditor";
import { DocumentsInput } from "@/components/admin/DocumentsInput";
import { CategorySelect, MethodSelect, RecommendationFields, SourceSelect } from "@/components/admin/NoticeFields";
import { Field, INPUT } from "@/components/admin/FormParts";
import { ReviewStateBadge } from "@/components/admin/ReviewStateBadge";
import { DETAIL_GRID, PageTop, Section } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { Loading } from "@/components/common/Loading";
import { Button } from "@/components/ui/button";
import { changeLabel, formatStamp } from "@/lib/admin/format";
import { CONDITION_TYPE_LABELS as TYPE_LABELS } from "@/lib/admin/preview";
import {
  conditionLabel,
  diffFields,
  documentEntries,
  errorMessage,
  fieldsFromScholarship,
  isVisibleToStudents,
  historyLabel,
  TAB_STATES,
  useAdminDetail,
  type EditableFields,
} from "@/lib/admin/store";
import { safeUrl } from "@/lib/format";
import { postAwardItems } from "@/lib/postAward";
import { cn } from "@/lib/utils";

const HISTORY_PREVIEW = 3;

export default function AdminEditPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { detail, setDetail, error, reload } = useAdminDetail(id);
  const [fields, setFields] = useState<EditableFields | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
  const history = record.history;
  const savedAt = TAB_STATES.draft.includes(record.state) ? history.find((h) => h.action === "edit" || h.action === "register")?.at : undefined;
  const flagReason = record.state === "needs_check" ? record.history.find((h) => h.action === "flag")?.note : null;
  const unsaved = diffFields(savedFields, fields, s);
  // 학생에게 보이는 승인본과 지금 폼의 차이 = 승인하면 바뀌는 내용
  const pendingChanges = diffFields(approvedFields, fields, s);
  const approveLabel = record.state === "pending" ? "공개하기" : record.state === "needs_check" ? "다시 공개하기" : pendingChanges.length > 0 ? "수정 반영하기" : "확인 완료";
  const changed = (...keys: (keyof EditableFields)[]) => keys.some((key) => form[key] !== approvedForm[key]);
  const bodyOutdated = form.notice_text.trim() !== "" && changed("deadline_school", "deadline_foundation") && !changed("notice_text");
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
        flash(res.changed ? "임시저장했어요. 학생에게는 아직 보이지 않아요." : "바뀐 내용이 없어요.");
      } catch (e) {
        flash(errorMessage(e, "임시저장하지 못했어요."), true);
      } finally {
        setBusy(false);
      }
    })();
  }
  function handleApprove() {
    void run(() => adminApi.approve(s.id, unsaved.length > 0 ? form : undefined), approveLabel === "확인 완료" ? "확인했어요." : "학생 화면에 반영했어요.");
  }
  function handleFlag() {
    const note = flagNote?.trim();
    if (!note) return;
    void run(() => adminApi.flag(s.id, note), "공고를 숨겼어요.").then((ok) => {
      if (!ok) return;
      setFlagNote(null);
      setConfirmDelete(false);
    });
  }
  async function handleDelete() {
    setBusy(true);
    setNotice(null);
    try {
      await adminApi.remove(s.id);
      navigate("/admin", { replace: true });
    } catch (e) {
      flash(errorMessage(e, "공고를 삭제하지 못했어요."), true);
      setBusy(false);
    }
  }
  async function handleRecipients() {
    try {
      await adminApi.downloadRecipients(s.id, approvedForm.name || s.name);
    } catch (e) {
      flash(errorMessage(e, "수혜 학생 파일을 받지 못했어요."), true);
    }
  }
  function handleDiscard() {
    if (!record?.draft) {
      setFields(approvedForm);
      return;
    }
    void run(() => adminApi.discard(s.id), "수정을 취소했어요.");
  }

  const sourceUrl = safeUrl((s.source_url ?? "").split(" | ")[0]?.trim());

  return (
    <AdminLayout>
      <PageTop eyebrow="SCHOLARSHIP DETAIL" title={fields.name || s.name} />

      <div className={DETAIL_GRID}>
        <div className="space-y-9">
          <Section title="공고 내용">
            <div className="grid gap-4">
              <Field label="공고명"><input className={INPUT} value={fields.name} onChange={(e) => set("name", e.target.value)} /></Field>
              <Field label="공고 본문"><textarea className={cn(INPUT, "h-64 py-2 leading-6")} maxLength={20000} value={fields.notice_text} onChange={(e) => set("notice_text", e.target.value)} placeholder="공고 글을 그대로 붙여 넣으세요." /></Field>
            </div>
          </Section>

          <Section title="기본 정보">
            <div className="grid gap-4 sm:grid-cols-2">
              <SourceSelect value={fields.source ?? s.source} onChange={(value) => set("source", value)} />
              <CategorySelect value={fields.category ?? s.category} onChange={(value) => set("category", value)} />
              <Field label="기관"><input className={INPUT} value={fields.organization} onChange={(e) => set("organization", e.target.value)} /></Field>
              <Field label="선발 규모"><input className={INPUT} value={fields.quota} onChange={(e) => set("quota", e.target.value)} /></Field>
              <div className="sm:col-span-2"><Field label="지원 금액"><input className={INPUT} value={fields.amount} onChange={(e) => set("amount", e.target.value)} /></Field></div>
              <RecommendationFields need={fields.recommendation ?? base?.recommendation ?? ""} from={fields.recommendation_from ?? base?.recommendation_from ?? ""} onNeed={(value) => set("recommendation", value)} onFrom={(value) => set("recommendation_from", value)} />
              <div className="sm:col-span-2"><Field label="공고 원문 링크"><input type="url" className={INPUT} value={fields.source_url ?? base?.source_url ?? ""} onChange={(e) => set("source_url", e.target.value)} placeholder="https://" /></Field></div>
            </div>
          </Section>

          <Section title="일정">
            <div className="grid gap-4 sm:grid-cols-2">
              <DateTimeField label="모집 시작" value={fields.recruit_start} onChange={(value) => set("recruit_start", value)} />
              <Field label="발표일"><input type="date" className={INPUT} value={fields.announce_at} onChange={(e) => set("announce_at", e.target.value)} /></Field>
              <DateTimeField label="교내 마감" value={fields.deadline_school} onChange={(value) => set("deadline_school", value)} />
              <DateTimeField label="재단 마감" value={fields.deadline_foundation} onChange={(value) => set("deadline_foundation", value)} />
            </div>
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={fields.rolling ?? s.rolling ?? false} onChange={(e) => set("rolling", e.target.checked)} />연중 수시 모집
            </label>
            {bodyOutdated && <p role="status" className="mt-3 text-xs font-semibold text-check">공고 본문의 마감일도 같이 수정해 주세요.</p>}
          </Section>

          <Section title="제출처·문의처">
            <div className="grid gap-4 sm:grid-cols-2">
              <MethodSelect value={fields.method ?? base?.method ?? ""} onChange={(value) => set("method", value ?? "")} />
              <Field label="제출처 링크"><input type="url" className={INPUT} value={fields.submit_url} onChange={(e) => set("submit_url", e.target.value)} placeholder="https://" /></Field>
              <EmailField label="제출·문의 이메일" value={fields.contact_email} onChange={(value) => set("contact_email", value)} />
              <Field label="문의 전화"><input type="tel" className={INPUT} value={fields.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} placeholder="02-000-0000" /></Field>
            </div>
          </Section>

          <Section title="자격 조건">
            <ol className="space-y-4">
              {(s.conditions ?? []).map((c, i) => (
                <li key={i} className="grid gap-x-4 gap-y-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 md:grid-cols-2">
                  <div className="flex flex-col">
                    <div className="mb-1.5 flex min-h-5 flex-wrap items-center gap-1.5 text-xs">
                      <span className="rounded-md border border-purple-200 bg-purple-50 px-1.5 py-0.5 font-bold text-primary">{TYPE_LABELS[c.type]}</span>
                      <span className="font-bold text-slate-700">{conditionLabel(s, i)}</span>
                    </div>
                    <ConditionInput condition={c} value={fields.conditions[i] ?? ""} onChange={(value) => setCondition(i, value)} label={conditionLabel(s, i)} />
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

          <Section title="제출 서류">
            <DocumentsInput items={fields.documents ?? documentEntries(s)} onChange={(items) => set("documents", items)} />
          </Section>

          <Section title="받은 뒤 지킬 것">
            <PostAwardEditor items={fields.post_award ?? postAwardItems(s)} onChange={(items) => set("post_award", items)} />
          </Section>

          <Section title="기타 확인 사항">
            <ExtraNotesEditor notes={fields.extra_notes} onChange={(notes) => set("extra_notes", notes)} />
          </Section>

          <Section title="첨부 파일">
            <AttachmentsEditor scholarshipId={s.id} attachments={detail?.attachments ?? []} onChanged={setDetail} />
          </Section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-20 lg:mt-9 lg:flex lg:max-h-[calc(100vh-6.5rem)] lg:flex-col lg:self-start">
          <section className="surface shrink-0 p-5">
            <div className="flex items-center justify-between gap-2">
              <SectionTitle>검수 처리</SectionTitle>
              <ReviewStateBadge state={record.state} />
            </div>
            <p className="mt-2 text-xs text-slate-500">{savedAt ? "임시저장" : "마지막 확인"} <b className="font-semibold text-slate-700">{formatStamp(savedAt ?? record.last_verified_at)}</b></p>
            {flagReason && <p className="text-wrap-ko mt-2 text-xs font-semibold text-check">숨긴 이유: {flagReason}</p>}
            {unsaved.length > 0 && <p className="mt-2 text-xs font-semibold text-check">저장하지 않은 수정 {unsaved.length}건</p>}
            <div className="mt-4 grid gap-2">
              <Button onClick={handleApprove} disabled={busy}><CheckCircle2 className="h-4 w-4" />{approveLabel}</Button>
              <Button variant="outline" onClick={handleSave} disabled={busy || unsaved.length === 0}><Save className="h-4 w-4" />임시저장</Button>
              {(record.draft || unsaved.length > 0) && (
                <Button variant="ghost" onClick={handleDiscard} disabled={busy}>
                  <Undo2 className="h-4 w-4" />수정 취소
                </Button>
              )}
              {!isVisibleToStudents(record.state) ? confirmDelete ? (
                <div className="rounded-lg border border-ineligible-line bg-white p-3">
                  <p className="text-sm font-bold">이 공고를 삭제할까요?</p>
                  <p className="mt-1 text-xs text-slate-500">삭제하면 되돌릴 수 없어요.</p>
                  <div className="mt-2 flex justify-end gap-2">
                    <Button size="sm" variant="outline" className="border-ineligible-line text-ineligible hover:bg-ineligible-soft" onClick={() => void handleDelete()} disabled={busy}>삭제</Button>
                    <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)} disabled={busy}>취소</Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" className="border-ineligible-line text-ineligible hover:bg-ineligible-soft" onClick={() => setConfirmDelete(true)} disabled={busy}>
                  <Trash2 className="h-4 w-4" />삭제하기
                </Button>
              ) : flagNote === null ? (
                <Button variant="outline" className="border-check-line text-check hover:bg-check-soft" onClick={() => setFlagNote("")}><EyeOff className="h-4 w-4" />숨기기</Button>
              ) : (
                <div className="rounded-lg border border-check-line bg-white p-3">
                  <label className="text-xs font-bold text-slate-700" htmlFor="flag-note">숨기는 이유</label>
                  <textarea id="flag-note" autoFocus value={flagNote} onChange={(e) => setFlagNote(e.target.value)} className={cn(INPUT, "mt-1.5 h-20 border-check-line py-2 focus:border-check-line focus:ring-0")} placeholder="예: 재단 마감일이 원문과 다름, 재공고 여부 확인" />
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                    <p className="text-[11px] text-slate-500">관리자만 보는 메모예요.</p>
                    <Button size="sm" onClick={handleFlag} disabled={busy || !flagNote.trim()}>확인</Button>
                    <Button size="sm" variant="outline" onClick={() => setFlagNote(null)}>닫기</Button>
                  </div>
                </div>
              )}
            </div>
            <p role="status" className={cn("mt-3 text-xs font-semibold", notice?.error ? "text-ineligible" : "text-brand")}>{notice?.text}</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-sm">
              {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-primary hover:underline">공고 원문 보기 <ExternalLink className="h-4 w-4" /></a>}
              <Button variant="outline" size="sm" disabled={!detail?.recipient_count} onClick={() => void handleRecipients()}>
                <Download className="h-3.5 w-3.5" />{detail?.recipient_count ? `수혜 학생 ${detail.recipient_count}명 CSV` : "수혜 학생 없음"}
              </Button>
            </div>
          </section>

          <section className="surface flex min-h-0 flex-col p-5">
            <SectionTitle count={history.length > 0 ? history.length : undefined} className="flex items-center gap-1.5"><History className="h-4 w-4" />수정 내역</SectionTitle>
            {history.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">아직 내역이 없어요.</p>
            ) : (
              <>
              <ol id="change-history" tabIndex={0} aria-label="수정 내역" className="mt-3 max-h-96 min-h-16 divide-y divide-slate-100 overflow-y-auto pr-1">
                {(showAllHistory ? history : history.slice(0, HISTORY_PREVIEW)).map((h, i) => (
                  <li key={h.id ?? `${h.at}-${i}`} className="py-2 text-xs first:pt-0">
                    <div className="flex items-start justify-between gap-2"><p className="text-sm font-bold">{historyLabel(history, history.indexOf(h), s.review?.status === "approved")}</p><p className="shrink-0 text-right leading-4 text-slate-500"><b className="block font-semibold">{h.by}</b>{formatStamp(h.at)}</p></div>
                    {h.changes.length > 0 && (
                      <details className="mt-0.5">
                        <summary className="inline-flex max-w-full cursor-pointer items-center text-sm text-slate-600 hover:text-brand"><span>{changeLabel(h.changes[0].label)}{h.changes.length > 1 ? ` 외 ${h.changes.length - 1}건` : ""}</span></summary>
                        <div className="mt-1.5"><ChangeTable changes={h.changes} compact /></div>
                      </details>
                    )}
                    {h.action === "flag" && h.note && <p className="text-wrap-ko mt-0.5 text-slate-500">{h.note}</p>}
                  </li>
                ))}
              </ol>
              {history.length > HISTORY_PREVIEW && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 w-full shrink-0"
                  aria-expanded={showAllHistory}
                  aria-controls="change-history"
                  onClick={() => setShowAllHistory((open) => !open)}
                >
                  {showAllHistory ? "수정 내역 접기" : `수정 내역 더보기 (${history.length - HISTORY_PREVIEW}건)`}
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
