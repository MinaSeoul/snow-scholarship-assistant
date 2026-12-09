import { BookmarkCheck, ChevronDown, ChevronUp, ClipboardList, FileText, LoaderCircle, MessageCircleQuestion, PencilLine, Upload, X } from "lucide-react";
import { useRef, useState, type ClipboardEvent } from "react";
import { Link } from "react-router-dom";
import { feedbackApi } from "@/api/client";
import { Button } from "@/components/ui/button";
import { EXPERIENCES_MAX, errorText, tidyExperiences, type ProfileFile } from "@/pages/Prepare/writing";

type Props = {
  /** 이 공고에서만 더한 경험 */
  value: string;
  fileName: string | null; // 불러온 파일 이름 (저장돼서 새로고침해도 보인다)
  onChange: (value: string, fileName?: string | null) => void;
  /** 프로필에 올려 둔 이력 자료. 기본으로 모두 쓰고, 이 공고에서만 파일·줄 단위로 뺄 수 있다 */
  profileFiles: ProfileFile[];
  profileOff: number[];
  profileLinesOff: Record<string, string[]>;
  onToggleProfileFile: (id: number) => void;
  onToggleProfileLine: (id: number, line: string) => void;
  /** 코치에 실제로 보내는 글자 수(프로필 이력 + 더한 경험)와 한도 초과로 잘렸는지 */
  composedChars: number;
  truncated: boolean;
  /** 주면 이력 섹션 맨 아래에 소재 찾기 시작 버튼을 둔다 (입력하고 바로 시작하게) */
  onStart?: () => void;
};

// 입력 예시: 어떤 모양이든 한 줄에 경험 하나씩 알아본다
const EXAMPLES: { title: string; text: string }[] = [
  {
    title: "엑셀·시트 표를 복사해 붙여 넣기",
    text: "기간 | 활동 | 역할 | 한 일·결과\n2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획, 예산 관리\n2025.09 | 학과 학술제 | 발표자 | 팀 프로젝트 결과 발표",
  },
  {
    title: "한 줄에 하나씩 적기",
    text: "2025.03~12 본당 청년회 총무로 수련회 2회를 기획했어요\n2025.09 학과 학술제에서 팀 프로젝트를 발표했어요\n2024 여름방학 지역 도서관 봉사 40시간",
  },
  {
    title: "경험마다 이렇게 쓰면 소재 찾기가 더 정확해요",
    text: "언제: 2025년 1학기\n무엇을: ○○ 수업 팀 프로젝트\n내 역할: 자료 조사와 발표\n결과·배운 점: 팀 발표 1위, 의견을 조율하는 법을 배움",
  },
];

/** 경험 목록: 프로필에 올려 둔 이력(기본 포함, 이 공고에서 파일·줄 단위로 제외 가능) + 이 공고에서만 더할 경험(파일 불러오기·붙여넣기).
 *  모든 문항 탭이 같이 쓰고, 이 공고의 빼기 설정과 더한 경험은 이 브라우저에 작성 내용과 함께 저장한다. 프로필의 원본과 파일 자체는 건드리지 않는다. */
export function ExperiencesBox({ value, fileName, onChange, profileFiles, profileOff, profileLinesOff, onToggleProfileFile, onToggleProfileLine, composedChars, truncated, onStart }: Props) {
  const [note, setNote] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const [openFile, setOpenFile] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const usedCount = profileFiles.filter((f) => !profileOff.includes(f.id)).length;
  const hasAny = composedChars > 0;

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setConverting(true);
    setNote(null);
    try {
      const res = await feedbackApi.convertExperiences(file);
      onChange(tidyExperiences(res.text), file.name);
      setNote(`${res.truncated ? "4,000자를 넘어 뒷부분은 잘렸어요. " : ""}이름·학번·연락처가 있으면 지우고 시작해 주세요.`);
    } catch (e) {
      setNote(errorText(e, "파일을 읽지 못했어요. 표를 복사해 붙여 넣어 주세요."));
    } finally {
      setConverting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  // 표처럼 보이는 붙여넣기(엑셀 탭·마크다운 표)는 서버의 정리 규칙으로 한 줄씩 정돈한다. 일반 글은 그대로 붙인다.
  // 서버가 못 받으면 예전처럼 탭만 ' | '로 바꿔 붙인다.
  const onPaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text");
    if (!/[\t|]|<br/i.test(text)) return;
    e.preventDefault();
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;
    const before = value.slice(0, start);
    const after = value.slice(end);
    let pasted = tidyExperiences(text);
    let truncatedPaste = false;
    setConverting(true);
    setNote(null);
    try {
      const res = await feedbackApi.convertExperiences(new File([text], "paste.txt", { type: "text/plain" }));
      pasted = res.text;
      truncatedPaste = res.truncated;
    } catch {
      // 서버 정리를 못 해도 붙여넣기는 막지 않는다
    } finally {
      setConverting(false);
    }
    const next = `${before}${before && !before.endsWith("\n") ? "\n" : ""}${pasted}${after && !after.startsWith("\n") ? "\n" : ""}${after}`;
    onChange(tidyExperiences(next));
    setNote(truncatedPaste || next.length > EXPERIENCES_MAX ? "4,000자를 넘어 뒷부분은 잘렸어요." : "표를 한 줄에 경험 하나씩 정리해서 붙였어요. 빈 칸은 -로 표시돼요.");
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <ClipboardList className="h-4 w-4 text-brand" />
          내 경험 목록
          <span className="font-normal text-ink-muted">(선택)</span>
        </p>
        <p className="text-wrap-ko text-xs leading-5 text-ink-sub">
          프로필에 올려 둔 이력이 기본으로 들어가고, 이 공고에서만 더하고 싶은 경험은 아래에 추가할 수 있어요. 소재 찾기가 이 목록에서 문항에 맞는 경험을 먼저 골라 드려요. 비워 두고 시작해도 돼요.
        </p>
      </div>

      {/* 프로필에서 불러온 이력 */}
      <div className="flex flex-col gap-2 rounded-xl border border-brand-line bg-brand-soft/30 px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
            <BookmarkCheck className="h-4 w-4 text-brand" />프로필에 올려 둔 이력
            {profileFiles.length > 0 && <span className="text-xs font-normal text-ink-muted">{usedCount} / {profileFiles.length}개 사용</span>}
          </p>
          <Link to="/profile" className="text-xs font-semibold text-brand hover:underline">프로필에서 관리</Link>
        </div>
        {profileFiles.length === 0 ? (
          <p className="text-wrap-ko text-xs leading-5 text-ink-sub">아직 올려 둔 이력이 없어요. 프로필에 이력 파일을 올려 두면 지원서를 쓸 때마다 다시 입력하지 않고 여기서 바로 불러와요.</p>
        ) : (
          <>
            <p className="text-wrap-ko text-xs leading-5 text-ink-sub">체크를 풀면 이 공고에서만 빠져요. 자료를 열어 줄 단위로 뺄 수도 있어요. 프로필의 원본은 그대로예요.</p>
            <ul className="flex flex-col gap-1.5">
              {profileFiles.map((file) => {
                const off = profileOff.includes(file.id);
                const open = openFile === file.id;
                const skipped = new Set(profileLinesOff[String(file.id)] ?? []);
                const lines = file.text.split("\n").filter((l) => l.trim());
                return (
                  <li key={file.id} className="rounded-lg border border-line bg-white px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={!off} onChange={() => onToggleProfileFile(file.id)} className="h-4 w-4 shrink-0 accent-brand" aria-label={`${file.name} 이 공고에서 사용`} />
                        <FileText className="h-3.5 w-3.5 shrink-0 text-brand" />
                        <span className={`truncate text-[13px] font-semibold ${off ? "text-ink-muted line-through" : "text-ink"}`}>{file.name}</span>
                      </label>
                      <span className="text-xs tabular-nums text-ink-muted">
                        {off ? "빠짐" : skipped.size > 0 ? `${lines.length - skipped.size}/${lines.length}줄` : `${lines.length}줄`}
                      </span>
                      <button type="button" onClick={() => setOpenFile(open ? null : file.id)} className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand hover:underline" aria-expanded={open}>
                        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}줄 보기
                      </button>
                    </div>
                    {open && (
                      <ul className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto border-t border-line pt-2">
                        {lines.map((line, i) => (
                          <li key={`${i}:${line}`}>
                            <label className="flex cursor-pointer items-start gap-2">
                              <input type="checkbox" checked={!off && !skipped.has(line)} disabled={off} onChange={() => onToggleProfileLine(file.id, line)} className="mt-1 h-3.5 w-3.5 shrink-0 accent-brand" aria-label={`줄 사용: ${line.slice(0, 30)}`} />
                              <span className={`text-wrap-ko text-xs leading-5 ${off || skipped.has(line) ? "text-ink-muted line-through" : "text-ink-sub"}`}>{line}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {/* 이 공고에서만 더할 경험 */}
      <p className="text-[13px] font-semibold text-ink">이 공고에서만 더할 경험 <span className="font-normal text-ink-muted">(선택)</span></p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col items-start gap-1.5 rounded-xl border border-line bg-white px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-soft text-xs text-brand">1</span>파일로 불러오기
          </p>
          <p className="text-wrap-ko text-xs leading-5 text-ink-sub">엑셀(.xlsx)·CSV·노션 마크다운(.md)·텍스트·워드·PDF, 2MB까지. 불러온 내용은 아래 칸에서 고칠 수 있어요.</p>
          <input
            ref={fileRef}
            type="file"
            // .xls·.hwp·.hwpx는 읽지 못하지만 고를 수는 있게 두고, 서버가 저장 방법을 안내한다
            accept=".xlsx,.xls,.csv,.tsv,.md,.txt,.docx,.pdf,.hwp,.hwpx"
            className="hidden"
            onChange={(e) => void loadFile(e.target.files?.[0])}
          />
          <Button type="button" size="sm" variant="outline" disabled={converting} onClick={() => fileRef.current?.click()}>
            {converting ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {converting ? "정리하는 중" : "파일 불러오기"}
          </Button>
        </div>
        <div className="flex flex-col items-start gap-1.5 rounded-xl border border-line bg-white px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-soft text-xs text-brand">2</span>직접 입력·붙여넣기
          </p>
          <p className="text-wrap-ko text-xs leading-5 text-ink-sub">엑셀·시트·노션의 표를 복사해 붙여 넣거나, 한 줄에 경험 하나씩 적어 주세요. 표는 자동으로 한 줄씩 정리돼요.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => areaRef.current?.focus()}>
            <PencilLine className="h-3.5 w-3.5" />아래 칸에 입력
          </Button>
        </div>
      </div>

      <details className="group rounded-xl border border-line bg-white px-3.5 py-2.5">
        <summary className="cursor-pointer text-[13px] font-semibold text-brand">입력 예시 보기</summary>
        <div className="mt-2 flex flex-col gap-3">
          {EXAMPLES.map((ex) => (
            <div key={ex.title} className="flex flex-col gap-1">
              <p className="text-xs font-bold text-ink-sub">{ex.title}</p>
              <pre className="text-wrap-ko overflow-x-auto whitespace-pre-wrap rounded-lg bg-sunken px-3 py-2 text-xs leading-5 text-ink-sub">{ex.text}</pre>
            </div>
          ))}
          <p className="text-xs text-ink-muted">언제·무엇을·내 역할·결과를 함께 적으면 소재 찾기가 더 구체적인 질문을 해요. 이름·학번·연락처는 빼고 넣어 주세요.</p>
        </div>
      </details>

      {fileName && value.trim() && (
        <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-lg border border-brand-line bg-brand-soft/50 px-2.5 py-1 text-xs font-semibold text-brand">
          <FileText className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{fileName}</span>
          <span className="shrink-0 font-normal text-ink-muted">에서 불러옴</span>
          <button
            type="button"
            aria-label="불러온 경험 목록 지우기"
            title="불러온 경험 목록 지우기"
            onClick={() => {
              onChange("", null);
              setNote(null);
            }}
            className="ml-0.5 shrink-0 rounded text-ink-muted hover:text-ineligible"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      )}

      <textarea
        ref={areaRef}
        value={value}
        onChange={(e) => onChange(tidyExperiences(e.target.value))}
        onPaste={(e) => void onPaste(e)}
        rows={8}
        aria-label="이 공고에서만 더할 경험"
        placeholder={"예) 2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획, 예산 관리\n    2025.09 | 학과 학술제 | 발표자 | 팀 프로젝트 결과 발표\n\n표를 복사해 붙여 넣거나, 한 줄에 경험 하나씩 적어 주세요."}
        className="text-wrap-ko max-h-[420px] min-h-[200px] w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand"
      />
      <div className="flex flex-wrap items-start justify-between gap-2">
        {note ? <span className="text-wrap-ko text-xs text-check">{note}</span> : <span />}
        <span className="shrink-0 text-xs tabular-nums text-ink-muted">소재 찾기에 보내는 경험 {composedChars.toLocaleString()} / {EXPERIENCES_MAX.toLocaleString()}자</span>
      </div>
      {truncated && (
        <p className="text-wrap-ko text-xs leading-5 text-check">합친 이력이 {EXPERIENCES_MAX.toLocaleString()}자를 넘어서 뒷부분은 소재 찾기에 보내지지 않아요. 위에서 덜 중요한 자료나 줄의 체크를 풀어 주세요.</p>
      )}
      <span className="text-xs text-ink-muted">모든 문항이 이 목록을 같이 써요. 이 공고의 설정과 더한 경험은 초안과 함께 이 브라우저에만 저장돼요(파일 자체는 저장하지 않아요).</span>

      {onStart && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Button type="button" onClick={onStart}>
            <MessageCircleQuestion className="h-4 w-4" />
            {hasAny ? "경험 목록으로 소재 찾기 시작" : "소재 찾기 대화 시작"}
          </Button>
          <span className="text-xs text-ink-muted">{hasAny ? "목록에서 문항에 맞는 경험을 먼저 추천해 드려요." : "목록 없이도 질문으로 소재를 찾아 드려요."}</span>
        </div>
      )}
    </div>
  );
}
