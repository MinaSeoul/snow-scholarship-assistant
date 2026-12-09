import { FileText, LoaderCircle, PencilLine, Plus, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { profileMaterialsApi, type ExperienceEntry, type MasterItem } from "@/api/client";
import { errorText } from "@/pages/Prepare/writing";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/common/Loading";

/** 프로필의 「내 지원서 자료」: 마스터 자소서(항목 5개, 모두 선택)와 이력 자료(파일·직접 입력).
 *  여기에 올려 두면 공고의 지원서 작성 화면이 불러와 쓰고, 그 공고에서만 일부를 뺄 수도 있다. */
export function ProfileMaterials({ studentId }: { studentId: string }) {
  const [items, setItems] = useState<MasterItem[] | null>(null);
  const [commonGuide, setCommonGuide] = useState("");
  const [maxChars, setMaxChars] = useState(2000);
  const [files, setFiles] = useState<ExperienceEntry[]>([]);
  const [limits, setLimits] = useState({ maxFiles: 5, maxChars: 4000 });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [master, list] = await Promise.all([profileMaterialsApi.master(studentId), profileMaterialsApi.files(studentId)]);
      setItems(master.items);
      setCommonGuide(master.common_guide);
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
        <h2 className="text-base font-extrabold">내 지원서 자료</h2>
        <p className="mt-2 text-[13px] text-ineligible">{error}</p>
        <Button className="mt-3" size="sm" variant="outline" onClick={() => void load()}>다시 불러오기</Button>
      </section>
    );
  }
  if (!items) return <div className="mt-6"><Loading label="저장해 둔 지원서 자료를 불러오고 있어요." /></div>;

  return (
    <section aria-label="내 지원서 자료" className="surface mt-6 overflow-hidden">
      <div className="border-b bg-slate-50/70 px-5 py-4">
        <h2 className="text-base font-extrabold">내 지원서 자료</h2>
        <p className="text-wrap-ko mt-1 text-[13px] leading-6 text-ink-sub">
          마스터 자소서와 이력을 미리 올려 두면, 장학금 지원서를 쓸 때 매번 다시 입력하지 않고 불러와 쓸 수 있어요. 공고에서 쓸 때 빼고 싶은 내용은 그 화면에서 뺄 수 있어요. <b>모두 선택 사항이에요.</b>
        </p>
      </div>
      <div className="flex flex-col gap-8 p-5">
        <MasterEssay studentId={studentId} items={items} commonGuide={commonGuide} maxChars={maxChars} onSaved={(item) => setItems((prev) => prev?.map((i) => (i.id === item.id ? item : i)) ?? prev)} />
        <ExperienceFiles studentId={studentId} files={files} limits={limits} onChange={setFiles} />
        <p className="text-wrap-ko text-xs leading-5 text-ink-muted">AI에는 공고의 지원서 작성 화면에서 고른 내용만 전달돼요. 이름·학번·연락처·주소는 적지 않아도 돼요.</p>
      </div>
    </section>
  );
}

// ---------- 마스터 자소서 ----------

function MasterEssay({ studentId, items, commonGuide, maxChars, onSaved }: { studentId: string; items: MasterItem[]; commonGuide: string; maxChars: number; onSaved: (item: MasterItem) => void }) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.text])));
  const [busy, setBusy] = useState<string | null>(null);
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
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-extrabold">마스터 자소서</h3>
        <p className="text-wrap-ko mt-1 text-xs leading-5 text-ink-sub">{commonGuide}</p>
      </div>
      {items.map((item, index) => {
        const draft = drafts[item.id] ?? "";
        const dirty = draft.trim() !== item.text;
        return (
          <div key={item.id} className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{index + 1}</span>
              <p className="text-[13px] font-bold text-ink">{item.title}</p>
              <span className="text-xs text-ink-muted">(선택)</span>
              {item.sensitive && <span className="rounded-full bg-check-soft px-2 py-0.5 text-xs font-semibold text-check">쓰고 싶은 범위만 적어 주세요</span>}
              {item.text && <span className="rounded-full bg-eligible-soft px-2 py-0.5 text-xs font-semibold text-eligible">작성함</span>}
            </div>
            <p className="text-wrap-ko text-xs leading-5 text-ink-sub">{item.guide}</p>
            <textarea
              value={draft}
              onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value.slice(0, maxChars) }))}
              rows={6}
              aria-label={item.title}
              placeholder="아직 쓰지 않았어요. 쓰고 싶을 때 적어 두면 돼요."
              className="text-wrap-ko max-h-[360px] min-h-[132px] w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button size="sm" disabled={!dirty || busy === item.id} onClick={() => void save(item)}>
                  {busy === item.id && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                  저장
                </Button>
                {item.text && (
                  <Button size="sm" variant="outline" disabled={busy === item.id} onClick={() => { if (window.confirm(`「${item.title}」를 지울까요?`)) { setDrafts((d) => ({ ...d, [item.id]: "" })); void profileMaterialsApi.saveMaster(studentId, item.id, "").then((s) => { onSaved(s); setNotes((n) => ({ ...n, [item.id]: "지웠어요." })); }).catch((e) => setNotes((n) => ({ ...n, [item.id]: errorText(e, "지우지 못했어요.") }))); } }}>
                    <Trash2 className="h-3.5 w-3.5" />지우기
                  </Button>
                )}
                {notes[item.id] && <span className="text-xs text-check">{notes[item.id]}</span>}
              </div>
              <span className="text-xs tabular-nums text-ink-muted">{draft.length.toLocaleString()} / {maxChars.toLocaleString()}자</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- 이력 자료 ----------

function ExperienceFiles({ studentId, files, limits, onChange }: { studentId: string; files: ExperienceEntry[]; limits: { maxFiles: number; maxChars: number }; onChange: (files: ExperienceEntry[]) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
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

  const upload = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      const entry = await profileMaterialsApi.uploadFile(studentId, file);
      onChange([...files, entry]);
      setNote("올렸어요. 이름·학번·연락처가 있으면 아래에서 열어 지워 주세요.");
    }, "파일을 올리지 못했어요.").finally(() => {
      if (fileRef.current) fileRef.current.value = "";
    });
  };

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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold">이력 자료 <span className="text-xs font-normal text-ink-muted">{files.length} / {limits.maxFiles}개 (선택)</span></h3>
          <p className="text-wrap-ko mt-1 text-xs leading-5 text-ink-sub">정리해 둔 이력 파일(엑셀·CSV·마크다운·텍스트·워드·PDF, 2MB까지)을 올리거나 직접 입력해 두세요. 파일 자체는 저장하지 않고 글로 바꾼 내용만 저장해요.</p>
        </div>
        <div className="flex gap-2">
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.tsv,.md,.txt,.docx,.pdf,.hwp,.hwpx" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          <Button size="sm" variant="outline" disabled={busy || full} onClick={() => fileRef.current?.click()}>
            {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}파일 올리기
          </Button>
          <Button size="sm" variant="outline" disabled={busy || full} onClick={() => setAdding((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />직접 입력
          </Button>
        </div>
      </div>
      {full && <p className="text-xs text-check">{limits.maxFiles}개를 모두 채웠어요. 안 쓰는 자료를 지우면 새로 올릴 수 있어요.</p>}

      {adding && (
        <div className="flex flex-col gap-2 rounded-xl border border-brand-line bg-brand-soft/30 p-4">
          <input value={newName} onChange={(e) => setNewName(e.target.value.slice(0, 80))} placeholder="이름 (선택, 예: 활동 이력)" aria-label="이력 자료 이름" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[13px] outline-none focus:border-brand" />
          <textarea
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            rows={8}
            aria-label="이력 내용"
            placeholder={"엑셀·노션의 표를 복사해 붙여 넣거나, 한 줄에 경험 하나씩 적어 주세요.\n예) 2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획, 예산 관리"}
            className="text-wrap-ko max-h-[320px] min-h-[160px] w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 outline-none focus:border-brand"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={busy || !newText.trim()} onClick={addText}>저장</Button>
            <Button size="sm" variant="outline" onClick={() => { setAdding(false); setNewText(""); setNewName(""); }}>취소</Button>
            <span className="ml-auto text-xs text-ink-muted">{limits.maxChars.toLocaleString()}자까지 저장돼요</span>
          </div>
        </div>
      )}

      {files.length === 0 && !adding && <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-xs text-ink-muted">아직 올린 이력 자료가 없어요.</p>}
      <ul className="flex flex-col gap-2">
        {files.map((file) => (
          <li key={file.id} className="rounded-xl border border-line bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-brand" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{file.name}</span>
              <span className="text-xs tabular-nums text-ink-muted">{file.chars.toLocaleString()}자</span>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(editing?.id === file.id ? null : { id: file.id, text: file.text })}>
                {editing?.id === file.id ? <X className="h-3.5 w-3.5" /> : <PencilLine className="h-3.5 w-3.5" />}{editing?.id === file.id ? "닫기" : "보기·고치기"}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => remove(file)} aria-label={`${file.name} 지우기`}>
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
                  className="text-wrap-ko max-h-[360px] min-h-[200px] w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 outline-none focus:border-brand"
                />
                <div className="flex items-center gap-2">
                  <Button size="sm" disabled={busy || !editing.text.trim() || editing.text.trim() === file.text} onClick={saveEdit}>저장</Button>
                  <span className="text-xs text-ink-muted">이름·학번·연락처가 있으면 지워 주세요. {editing.text.length.toLocaleString()} / {limits.maxChars.toLocaleString()}자</span>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {note && <p className="text-wrap-ko text-xs text-check">{note}</p>}
    </div>
  );
}
