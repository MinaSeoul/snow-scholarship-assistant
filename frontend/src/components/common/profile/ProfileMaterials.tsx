import { SectionTitle } from "@/components/common/SectionTitle";
import { BookOpen, CalendarCheck, FileText, LoaderCircle, PencilLine, Plus, Sprout, Target, Trash2, WalletCards, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { profileMaterialsApi, type ExperienceEntry, type MasterItem } from "@/api/client";
import { errorText } from "@/pages/Prepare/writing";
import { FilePicker } from "@/components/admin/FilePicker";
import { CollapsibleRow, DetailCard, DetailSection } from "@/components/common/DetailParts";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/common/Loading";

/** 프로필의 「내 지원서 자료」: 마스터 자소서(항목 5개, 모두 선택)와 이력 자료(파일·직접 입력).
 *  여기에 올려 두면 공고의 지원서 작성 화면이 불러와 쓰고, 그 공고에서만 일부를 뺄 수도 있다. */
export function ProfileMaterials({ studentId }: { studentId: string }) {
  const [items, setItems] = useState<MasterItem[] | null>(null);
  const [maxChars, setMaxChars] = useState(2000);
  const [files, setFiles] = useState<ExperienceEntry[]>([]);
  const [limits, setLimits] = useState({ maxFiles: 5, maxChars: 4000 });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [master, list] = await Promise.all([profileMaterialsApi.master(studentId), profileMaterialsApi.files(studentId)]);
      setItems(master.items);
      setMaxChars(master.max_chars_per_item);
      setFiles(list.files);
      setLimits({ maxFiles: list.max_files, maxChars: list.max_chars_per_file });
    } catch (e) {
      setError(errorText(e, "저장해 둔 자료를 불러오지 못했어요."));
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !items) {
    return (
      <section className="surface mt-6 p-5">
        <SectionTitle>내 지원서 자료</SectionTitle>
        <p className="mt-2 text-[13px] text-ineligible">{error}</p>
        <Button className="mt-3 h-8 px-3.5 text-[13px]" variant="outline" onClick={() => void load()}>다시 불러오기</Button>
      </section>
    );
  }
  if (!items) return <div className="mt-6"><Loading label="저장해 둔 지원서 자료를 불러오고 있어요." /></div>;

  return (
    <>
        <MasterEssay studentId={studentId} items={items} maxChars={maxChars} onSaved={(item) => setItems((prev) => prev?.map((i) => (i.id === item.id ? item : i)) ?? prev)} />
        <ExperienceFiles studentId={studentId} files={files} limits={limits} onChange={setFiles} />
        <p className="text-wrap-ko text-xs leading-5 text-slate-500">지원서 작성 화면에서 고른 내용만 AI에 전달돼요.</p>
    </>
  );
}

// ---------- 마스터 자소서 ----------

const ITEM_ICONS: Record<string, LucideIcon> = {
  growth: Sprout,
  experience: BookOpen,
  economic: WalletCards,
  study_plan: CalendarCheck,
  career: Target,
};

function MasterEssay({ studentId, items, maxChars, onSaved }: { studentId: string; items: MasterItem[]; maxChars: number; onSaved: (item: MasterItem) => void }) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.text])));
  const [busy, setBusy] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const save = async (item: MasterItem) => {
    setBusy(item.id);
    setNotes((n) => ({ ...n, [item.id]: "" }));
    try {
      const saved = await profileMaterialsApi.saveMaster(studentId, item.id, drafts[item.id] ?? "");
      onSaved(saved);
      setDrafts((d) => ({ ...d, [item.id]: saved.text }));
      setNotes((n) => ({ ...n, [item.id]: saved.text ? "저장했어요." : "비워서 지웠어요." }));
    } catch (e) {
      setNotes((n) => ({ ...n, [item.id]: errorText(e, "저장하지 못했어요. 잠시 후 다시 시도해 주세요.") }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <DetailSection title="마스터 자소서">
      <DetailCard className="divide-y divide-slate-100">
      {items.map((item) => {
        const draft = drafts[item.id] ?? "";
        const dirty = draft.trim() !== item.text;
        const open = openIds.includes(item.id);
        const Icon = ITEM_ICONS[item.id] ?? FileText;
        return (
          <CollapsibleRow
            key={item.id}
            open={open}
            onToggle={() => setOpenIds((prev) => (open ? prev.filter((id) => id !== item.id) : [...prev, item.id]))}
            title={
              <>
                <Icon className="h-4 w-4 shrink-0 text-primary" />
                {item.title}
                {item.text && <span className="rounded-full bg-eligible-soft px-2 py-0.5 text-xs font-semibold text-eligible">작성함</span>}
                {dirty && <span className="rounded-full bg-check-soft px-2 py-0.5 text-xs font-semibold text-check">저장 전</span>}
              </>
            }
          >
            <div className="flex flex-col gap-2">
            <p className="text-wrap-ko text-sm leading-6 text-slate-600">{item.guide}</p>
            <textarea
              value={draft}
              onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value.slice(0, maxChars) }))}
              rows={6}
              aria-label={item.title}
              placeholder="여기에 적어 주세요."
              className="text-wrap-ko max-h-[360px] min-h-[132px] w-full resize-y rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs tabular-nums text-ink-muted">{draft.length.toLocaleString()} / {maxChars.toLocaleString()}자</span>
              <div className="flex items-center gap-2">
                {notes[item.id] && <span className="text-xs text-check">{notes[item.id]}</span>}
                {item.text && (
                  <Button className="h-8 px-3.5 text-[13px]" variant="outline" disabled={busy === item.id} onClick={() => { if (window.confirm(`「${item.title}」를 지울까요?`)) { setDrafts((d) => ({ ...d, [item.id]: "" })); void profileMaterialsApi.saveMaster(studentId, item.id, "").then((s) => { onSaved(s); setNotes((n) => ({ ...n, [item.id]: "지웠어요." })); }).catch((e) => setNotes((n) => ({ ...n, [item.id]: errorText(e, "지우지 못했어요.") }))); } }}>
                    <Trash2 className="h-3.5 w-3.5" />지우기
                  </Button>
                )}
                <Button className="h-8 px-3.5 text-[13px]" disabled={!dirty || busy === item.id} onClick={() => void save(item)}>
                  {busy === item.id && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                  저장
                </Button>
              </div>
            </div>
            </div>
          </CollapsibleRow>
        );
      })}
      </DetailCard>
    </DetailSection>
  );
}

// ---------- 이력 자료 ----------

function ExperienceFiles({ studentId, files, limits, onChange }: { studentId: string; files: ExperienceEntry[]; limits: { maxFiles: number; maxChars: number }; onChange: (files: ExperienceEntry[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newText, setNewText] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const full = files.length >= limits.maxFiles;

  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setNote(errorText(e, fallback));
    } finally {
      setBusy(false);
    }
  };

  const upload = (picked: File[]) =>
    void run(async () => {
      let next = files;
      for (const file of picked.slice(0, limits.maxFiles - files.length)) {
        next = [...next, await profileMaterialsApi.uploadFile(studentId, file)];
        onChange(next);
      }
      setNote(picked.length > limits.maxFiles - files.length ? `${limits.maxFiles}개까지만 올렸어요.` : "올렸어요. 개인정보가 있으면 아래에서 열어 지워 주세요.");
    }, "파일을 올리지 못했어요.");

  const addText = () =>
    void run(async () => {
      const entry = await profileMaterialsApi.addText(studentId, newText, newName.trim() || undefined);
      onChange([...files, entry]);
      setAdding(false);
      setNewName("");
      setNewText("");
      setNote("저장했어요. 표는 한 줄에 경험 하나씩 정리돼요.");
    }, "저장하지 못했어요.");

  const saveEdit = () => {
    if (!editing) return;
    void run(async () => {
      const entry = await profileMaterialsApi.updateFile(studentId, editing.id, { text: editing.text });
      onChange(files.map((f) => (f.id === entry.id ? entry : f)));
      setEditing(null);
      setNote("고쳐서 저장했어요.");
    }, "고치지 못했어요.");
  };

  const remove = (file: ExperienceEntry) => {
    if (!window.confirm(`「${file.name}」를 지울까요?`)) return;
    void run(async () => {
      await profileMaterialsApi.removeFile(studentId, file.id);
      onChange(files.filter((f) => f.id !== file.id));
      if (editing?.id === file.id) setEditing(null);
    }, "지우지 못했어요.");
  };

  return (
    <DetailSection
      title="이력 자료"
      note={
        <span className="-my-1 inline-flex flex-wrap items-center gap-2">
          <span className="mr-1 tabular-nums">{files.length} / {limits.maxFiles}개</span>
          <Button className="h-8 px-3.5 text-[13px]" variant="outline" disabled={busy || full} onClick={() => setAdding((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />직접 입력
          </Button>
        </span>
      }
    >
      <DetailCard className="divide-y divide-slate-100">
      {full && <p className="px-4 py-3 text-xs text-check sm:px-5">{limits.maxFiles}개를 모두 채웠어요. 안 쓰는 자료를 지우면 새로 올릴 수 있어요.</p>}

      {adding && (
        <div className="flex flex-col gap-2 p-4 sm:p-5">
          <input value={newName} onChange={(e) => setNewName(e.target.value.slice(0, 80))} placeholder="이름 (선택, 예: 활동 이력)" aria-label="이력 자료 이름" className="w-full rounded-lg border border-line bg-white px-3 py-1.5 text-[13px] outline-none focus:border-brand" />
          <textarea
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            rows={8}
            aria-label="이력 내용"
            placeholder={"엑셀·노션의 표를 복사해 붙여 넣거나, 한 줄에 경험 하나씩 적어 주세요.\n예) 2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획, 예산 관리"}
            className="text-wrap-ko max-h-[320px] min-h-[160px] w-full resize-y rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-6 outline-none focus:border-brand"
          />
          <div className="flex items-center gap-2">
            <span className="mr-auto text-xs text-ink-muted">{limits.maxChars.toLocaleString()}자까지 저장돼요</span>
            <Button className="h-8 px-3.5 text-[13px]" variant="outline" onClick={() => { setAdding(false); setNewText(""); setNewName(""); }}>취소</Button>
            <Button className="h-8 px-3.5 text-[13px]" disabled={busy || !newText.trim()} onClick={addText}>저장</Button>
          </div>
        </div>
      )}

      {!full && (
        <div className="p-4 sm:p-5">
          <FilePicker accept=".pdf,.docx,.xlsx,.csv,.tsv,.md,.txt" hint="PDF·워드·엑셀·CSV·텍스트, 파일당 2MB (글 내용만 저장돼요)" maxBytes={2 * 1024 * 1024} disabled={busy} onPick={upload} />
        </div>
      )}
      {files.length > 0 && <ul className="divide-y divide-slate-100">
        {files.map((file) => (
          <li key={file.id} className="px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-brand" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{file.name}</span>
              <span className="text-xs tabular-nums text-ink-muted">{file.chars.toLocaleString()}자</span>
              <Button className="h-8 px-3.5 text-[13px]" variant="outline" disabled={busy} onClick={() => setEditing(editing?.id === file.id ? null : { id: file.id, text: file.text })}>
                {editing?.id === file.id ? <X className="h-3.5 w-3.5" /> : <PencilLine className="h-3.5 w-3.5" />}{editing?.id === file.id ? "닫기" : "보기·고치기"}
              </Button>
              <Button className="h-8 px-3.5 text-[13px]" variant="outline" disabled={busy} onClick={() => remove(file)} aria-label={`${file.name} 지우기`}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            {editing?.id === file.id && (
              <div className="mt-3 flex flex-col gap-2">
                <textarea
                  value={editing.text}
                  onChange={(e) => setEditing({ id: file.id, text: e.target.value.slice(0, limits.maxChars) })}
                  rows={10}
                  aria-label={`${file.name} 내용`}
                  className="text-wrap-ko max-h-[360px] min-h-[200px] w-full resize-y rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-6 outline-none focus:border-brand"
                />
                <div className="flex items-center gap-2">
                  <span className="mr-auto text-xs text-ink-muted">이름·학번·연락처가 있으면 지워 주세요. {editing.text.length.toLocaleString()} / {limits.maxChars.toLocaleString()}자</span>
                  <Button className="h-8 px-3.5 text-[13px]" disabled={busy || !editing.text.trim() || editing.text.trim() === file.text} onClick={saveEdit}>저장</Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>}
      {note && <p className="text-wrap-ko px-4 py-3 text-xs text-check sm:px-5">{note}</p>}
      </DetailCard>
    </DetailSection>
  );
}
