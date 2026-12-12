import { SectionTitle } from "@/components/common/SectionTitle";
import { Eye, Save, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { adminApi, type ExtractedCondition, type ExtractStep, type NewNotice } from "@/api/client";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { DateTimeField } from "@/components/admin/DateTimeField";
import { EmailField } from "@/components/admin/EmailField";
import { ExtraNotesEditor } from "@/components/admin/ExtraNotesEditor";
import { PostAwardEditor } from "@/components/admin/PostAwardEditor";
import { AutofillProgress } from "@/components/admin/AutofillProgress";
import { ExtractedConditions } from "@/components/admin/ExtractedConditions";
import { FileList } from "@/components/admin/FileList";
import { formFromFile, FormsEditor, type FormEntry } from "@/components/admin/FormsEditor";
import { EMPTY_PREP, PrepEditor } from "@/components/admin/PrepEditor";
import { GroupSelect } from "@/components/admin/GroupSelect";
import { FilePicker } from "@/components/admin/FilePicker";
import { DocumentsInput, type DocumentEntry } from "@/components/admin/DocumentsInput";
import { Field, INPUT, LONG_TEXTAREA, TEXTAREA } from "@/components/admin/FormParts";
import { CategorySelect, MethodSelect, RecommendationFields, SourceSelect } from "@/components/admin/NoticeFields";
import { DETAIL_GRID, PageTop, Section, SectionGroup } from "@/components/admin/PageParts";
import { Button } from "@/components/ui/button";
import { isEmail } from "@/lib/admin/email";
import { MAX_FILES, NOTICE_ACCEPT, NOTICE_HINT } from "@/lib/admin/files";
import { errorMessage } from "@/lib/admin/store";
import { cn } from "@/lib/utils";

const EMPTY: NewNotice = {
  source: "", category: "", name: "", organization: "", amount: "", quota: "",
  recruit_start: "", deadline_school: "", deadline_foundation: "", announce_at: "", rolling: false,
  method: null, submit_url: "", source_url: "", recommendation: "", recommendation_from: "", contact_email: "", contact_phone: "", notice_text: "",
  conditions: [], documents: [], forms: [], prep: EMPTY_PREP, group_id: "", posted_at: "", extra_notes: [], post_award: null, publish: true,
};


function lines(text: string): string[] {
  return text.split("\n").map((line) => line.replace(/^\s*(?:[-·•*]|\d+[.)])\s+/, "").trim()).filter(Boolean);
}

function problemOf(n: NewNotice, fileCount: number): string | null {
  if (!n.name.trim()) return "공고명을 적어 주세요.";
  if (!n.source || !n.category) return "구분과 유형을 골라 주세요.";
  if (!n.notice_text.trim() && fileCount === 0) return "공고 본문을 적거나 공고 파일을 올려 주세요.";
  for (const [value, label] of [[n.recruit_start, "모집 시작"], [n.deadline_school, "교내 마감"], [n.deadline_foundation, "재단 마감"]]) {
    if (value.startsWith("T")) return `${label} 날짜를 적어 주세요.`;
  }
  if (fileCount > MAX_FILES) return `파일은 모두 합쳐 ${MAX_FILES}개까지 올릴 수 있어요.`;
  if (n.contact_email.trim() && !isEmail(n.contact_email)) return "메일 주소 형식을 확인해 주세요.";
  return null;
}

export default function AdminRegisterPage() {
  const navigate = useNavigate();
  const [notice, setNotice] = useState<NewNotice>(EMPTY);
  const [required, setRequired] = useState("");
  const [excluded, setExcluded] = useState("");
  const [documents, setDocuments] = useState<DocumentEntry[]>([]);
  const [noticeFiles, setNoticeFiles] = useState<File[]>([]);
  const [forms, setForms] = useState<File[]>([]);
  const [formRows, setFormRows] = useState<FormEntry[]>([]);
  const files = [...noticeFiles, ...forms];
  const fileNames = files.map((f) => f.name);

  function keepFiles(names: string[]) {
    setFormRows((rows) => rows.map((row) => (row.file && !names.includes(row.file) ? { ...row, file: null } : row)));
  }
  const abort = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [steps, setSteps] = useState<ExtractStep[]>([]);
  const [finished, setFinished] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedCondition[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [autoText, setAutoText] = useState("");
  const [programs, setPrograms] = useState<string[]>([]);
  const filledByAi = useRef<{ fields: Record<string, unknown>; documents: DocumentEntry[]; extra: NewNotice["extra_notes"]; award: NewNotice["post_award"] }>({ fields: {}, documents: [], extra: [], award: null });
  const [read, setRead] = useState(false);
  const [missing, setMissing] = useState<Record<string, string>>({});
  const [readError, setReadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof NewNotice>(key: K, value: NewNotice[K]) => setNotice((n) => ({ ...n, [key]: value }));

  const reason = (key: keyof NewNotice) => `확인 필요 (${missing[key] ?? "공고 미명시"})`;
  const needsCheck = (key: keyof NewNotice) => read && !notice[key] && reason(key);
  const noDeadline = !notice.deadline_school && !notice.deadline_foundation && !notice.rolling;
  const dateCheck = (key: "recruit_start" | "deadline_school" | "deadline_foundation") => {
    if (!read) return false;
    if (notice[key]) return !notice[key].includes("T") && "확인 필요 (시각 미명시)";
    return (key === "recruit_start" || noDeadline || Boolean(missing[key])) && reason(key);
  };

  async function autofill(pick?: string) {
    const typed = notice.name.trim() && notice.name !== filledByAi.current.fields.name ? notice.name.trim() : "";
    const target = pick ?? typed;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const controller = new AbortController();
    abort.current = controller;
    setReading(true);
    setFinished(false);
    setSteps([]);
    setReadError(null);
    try {
      const result = await adminApi.extract(noticeFiles.length > 0 && notice.notice_text === autoText ? "" : notice.notice_text, noticeFiles, (step) => setSteps((now) => [...now, step]), controller.signal, target);
      if (!target && (result.programs ?? []).length > 1 && Object.keys(result.fields).length === 0) {
        setPrograms(result.programs ?? []);
        setNotes(result.notes ?? []);
        return;
      }
      const body = result.fields.notice_text;
      if (body) setAutoText(body);
      const before = filledByAi.current;
      const fields = result.fields;
      setNotice((n) => {
        const next = { ...n } as Record<string, unknown>;
        for (const [key, value] of Object.entries(fields)) {
          const open = next[key] === EMPTY[key as keyof NewNotice] || (pick !== undefined && next[key] === before.fields[key]);
          if (key === "notice_text" ? !n.notice_text.trim() || n.notice_text === autoText : open) next[key] = value;
        }
        const filled = next as unknown as NewNotice;
        const keepExtra = n.extra_notes.length > 0 && !(pick !== undefined && same(n.extra_notes, before.extra));
        const keepAward = Boolean(n.post_award?.length) && !(pick !== undefined && same(n.post_award, before.award));
        return {
          ...filled, rolling: n.rolling || Boolean(result.rolling),
          extra_notes: keepExtra ? n.extra_notes : (result.extra_notes ?? []),
          post_award: keepAward ? n.post_award : result.post_award?.length ? result.post_award : pick !== undefined ? null : n.post_award,
        };
      });
      setPrograms(target ? [] : (result.programs ?? []));
      setExtracted(result.conditions ?? []);
      setRead(true);
      setFinished(true);
      setMissing(result.missing ?? {});
      setNotes(result.notes ?? []);
      const found = (result.documents ?? []).map((d) => ({ name: d.name, required: d.required !== false }));
      setDocuments((now) => (now.length > 0 && !(pick !== undefined && same(now, before.documents)) ? now : found));
      filledByAi.current = { fields, documents: found, extra: result.extra_notes ?? [], award: result.post_award?.length ? result.post_award : null };
    } catch (e) {
      if (!controller.signal.aborted) setReadError(errorMessage(e, "공고를 읽지 못했어요."));
    } finally {
      setReading(false);
    }
  }

  async function submit(publish: boolean) {
    const problem = problemOf(notice, files.length);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const { scholarship } = await adminApi.register(
        {
          ...notice,
          publish,
          conditions: [
            ...extracted.map(({ check: _check, ...condition }) => condition),
            ...lines(required).map((text) => ({ type: "required" as const, text })),
            ...lines(excluded).map((text) => ({ type: "exclude" as const, text })),
          ],
          documents,
          forms: formRows.filter((row) => row.name.trim()),
        },
        files,
      );
      navigate(`/admin/${publish ? "preview" : "scholarships"}/${encodeURIComponent(scholarship.id)}`);
    } catch (e) {
      setError(errorMessage(e, "공고를 등록하지 못했어요."));
      setBusy(false);
    }
  }

  return (
    <AdminLayout>
      <PageTop eyebrow="NEW SCHOLARSHIP" title="공고 직접 등록" />
      <div className={DETAIL_GRID}>
        <SectionGroup initiallyOpen={true}>
          <Section title="공고 파일">
            <FilePicker accept={NOTICE_ACCEPT} hint={NOTICE_HINT} disabled={busy || reading} onPick={(picked) => setNoticeFiles((now) => [...now, ...picked])} />
            <FileList files={noticeFiles} disabled={busy || reading} onChange={(next) => { setNoticeFiles(next); keepFiles([...next, ...forms].map((f) => f.name)); }} />
            <Button type="button" className="mt-3" disabled={busy || reading || (noticeFiles.length === 0 && !notice.notice_text.trim())} onClick={() => void autofill()}>
              <Sparkles className="h-4 w-4" />{reading ? "공고 읽는 중…" : "공고에서 자동 채우기"}
            </Button>
            {readError && <p role="alert" className="mt-2 text-xs font-semibold text-ineligible">{readError}</p>}
            {notes.length > 0 && (
              <div role="status" className="mt-3 rounded-lg border border-line px-3 py-2 text-sm">
                <ul className="list-disc space-y-1 pl-5 text-slate-600">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </div>
            )}
            {programs.length > 1 && !reading && (
              <div className="mt-3">
                <p className="text-xs font-semibold text-slate-600">공고에 장학금이 여러 개 있어요. 등록할 장학금을 고르면 그 장학금 기준으로 채워요</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {programs.map((name) => (
                    <Button key={name} type="button" variant="outline" size="sm" disabled={busy} onClick={() => void autofill(name)}>{name}</Button>
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section title="공고 내용">
            <div className="space-y-4">
              <Field label="공고명" check={needsCheck("name")} required><input className={INPUT} maxLength={200} value={notice.name} onChange={(e) => set("name", e.target.value)} /></Field>
              <Field label="공고 본문" check={needsCheck("notice_text")}><textarea className={LONG_TEXTAREA} maxLength={20000} value={notice.notice_text} onChange={(e) => set("notice_text", e.target.value)} placeholder="공고 글을 그대로 붙여 넣으세요." /></Field>
            </div>
          </Section>

          <Section title="기본 정보">
            <div className="grid gap-4 sm:grid-cols-2">
              <SourceSelect value={notice.source} onChange={(value) => set("source", value)} check={needsCheck("source")} />
              <CategorySelect value={notice.category} onChange={(value) => set("category", value)} check={needsCheck("category")} />
              <Field label="기관" check={needsCheck("organization")}><input className={INPUT} maxLength={100} value={notice.organization} onChange={(e) => set("organization", e.target.value)} placeholder="예: 학생지원팀" /></Field>
              <Field label="선발 규모" check={needsCheck("quota")}><input className={INPUT} value={notice.quota} onChange={(e) => set("quota", e.target.value)} placeholder="예: 20명 내외" /></Field>
              <div className="sm:col-span-2"><Field label="지원 금액" check={needsCheck("amount")}><input className={INPUT} value={notice.amount} onChange={(e) => set("amount", e.target.value)} placeholder="예: 100만원" /></Field></div>
              <RecommendationFields need={notice.recommendation} from={notice.recommendation_from} onNeed={(value) => set("recommendation", value)} onFrom={(value) => set("recommendation_from", value)} check={needsCheck("recommendation")} />
              <div className="sm:col-span-2"><Field label="공고 원문 링크" check={needsCheck("source_url")}><input type="url" className={INPUT} value={notice.source_url} onChange={(e) => set("source_url", e.target.value)} placeholder="https://" /></Field></div>
              <div className="sm:col-span-2"><GroupSelect value={notice.group_id} onChange={(value) => set("group_id", value)} emptyLabel="새 장학 (묶지 않음)" /></div>
            </div>
          </Section>

          <Section title="일정">
            <div className="grid gap-4 sm:grid-cols-2">
              <DateTimeField label="모집 시작" check={dateCheck("recruit_start")} value={notice.recruit_start} onChange={(value) => set("recruit_start", value)} />
              <Field label="발표일" check={needsCheck("announce_at")}><input type="date" className={INPUT} value={notice.announce_at} onChange={(e) => set("announce_at", e.target.value)} /></Field>
              <DateTimeField label="교내 마감" check={dateCheck("deadline_school")} value={notice.deadline_school} onChange={(value) => set("deadline_school", value)} />
              <DateTimeField label="재단 마감" check={dateCheck("deadline_foundation")} value={notice.deadline_foundation} onChange={(value) => set("deadline_foundation", value)} />
              <Field label="공고 게시일" hint="비우면 오늘"><input type="date" className={INPUT} value={notice.posted_at} onChange={(e) => set("posted_at", e.target.value)} /></Field>
            </div>
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={notice.rolling} onChange={(e) => set("rolling", e.target.checked)} />연중 수시 모집
            </label>
          </Section>

          <Section title="제출처·문의처">
            <div className="grid gap-4 sm:grid-cols-2">
              <MethodSelect value={notice.method} onChange={(value) => set("method", value)} check={needsCheck("method")} />
              <Field label="제출처 링크" check={needsCheck("submit_url")}><input type="url" className={INPUT} value={notice.submit_url} onChange={(e) => set("submit_url", e.target.value)} placeholder="https://" /></Field>
              <EmailField label="제출·문의 이메일" check={needsCheck("contact_email")} value={notice.contact_email} onChange={(value) => set("contact_email", value)} />
              <Field label="문의 전화" check={needsCheck("contact_phone")}><input type="tel" className={INPUT} maxLength={50} value={notice.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} placeholder="02-000-0000" /></Field>
            </div>
          </Section>

          <Section title="자격 조건">
            {extracted.length > 0 && <div className="mb-5 border-b border-slate-100 pb-5"><ExtractedConditions items={extracted} onChange={setExtracted} /></div>}
            <div className="grid gap-4">
              <Field label={extracted.length > 0 ? "필수 조건 추가" : "필수 조건"} check={read && extracted.length === 0 && !required.trim() && "확인 필요 (공고 미명시)"} hint="한 줄에 하나씩 적어 주세요"><textarea className={TEXTAREA} value={required} onChange={(e) => setRequired(e.target.value)} placeholder={"학부 재학생\n직전 학기 평점 3.0 이상"} /></Field>
              <Field label={extracted.length > 0 ? "제외 조건 추가" : "제외 조건"} hint="한 줄에 하나씩 적어 주세요"><textarea className={TEXTAREA} value={excluded} onChange={(e) => setExcluded(e.target.value)} placeholder="타 장학금 중복 수혜자" /></Field>
            </div>
          </Section>

          <Section title="제출 서류">
            <DocumentsInput items={documents} onChange={setDocuments} check={read && documents.length === 0 && "확인 필요 (공고 미명시)"} />
          </Section>

          <Section title="지원 양식">
            <FormsEditor items={formRows} files={fileNames} onChange={setFormRows} />
          </Section>

          <Section title="지원 준비">
            <PrepEditor value={notice.prep} onChange={(prep) => setNotice((n) => ({ ...n, prep }))} />
          </Section>

          <Section title="받은 뒤 지킬 것">
            <PostAwardEditor items={notice.post_award ?? []} onChange={(items) => set("post_award", items)} />
          </Section>

          <Section title="기타 확인 사항">
            <ExtraNotesEditor notes={notice.extra_notes} onChange={(notes) => set("extra_notes", notes)} />
          </Section>

          <Section title="첨부 파일">
            <FilePicker hint="신청서·자기소개서 양식 등 학생이 내려받을 파일, 파일당 10MB" disabled={busy || reading} onPick={(picked) => { setForms((now) => [...now, ...picked]); setFormRows((rows) => [...rows, ...picked.filter((f) => !rows.some((r) => r.file === f.name)).map((f) => formFromFile(f.name))]); }} />
            <FileList files={forms} disabled={busy || reading} onChange={(next) => { setForms(next); keepFiles([...noticeFiles, ...next].map((f) => f.name)); }} />
          </Section>
        </SectionGroup>

        <aside className="lg:mt-11 lg:sticky lg:top-24 lg:self-start">
          <section className="surface p-5">
            <SectionTitle>등록</SectionTitle>
            <div className="mt-4 grid gap-2">
              <Button disabled={busy || reading} onClick={() => void submit(true)}><Eye className="h-4 w-4" />{busy ? "등록하는 중…" : "공개하기"}</Button>
              <Button variant="outline" disabled={busy || reading} onClick={() => void submit(false)}><Save className="h-4 w-4" />임시저장</Button>
            </div>
            {error && <p role="alert" className="mt-3 text-xs font-semibold text-ineligible">{error}</p>}
          </section>
        </aside>
      </div>
      <AutofillProgress active={reading} finished={finished} steps={steps} onCancel={() => abort.current?.abort()} onClose={() => setFinished(false)} />
    </AdminLayout>
  );
}
