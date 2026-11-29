import { ClipboardList, FileText, LoaderCircle, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { feedbackApi } from "@/api/client";
import { Button } from "@/components/ui/button";
import { EXPERIENCES_MAX, errorText, tidyExperiences } from "@/pages/Prepare/writing";

type Props = {
  value: string;
  fileName: string | null; // 불러온 파일 이름 (저장돼서 새로고침해도 보인다)
  onChange: (value: string, fileName?: string | null) => void;
};

/** 경험 목록 입력 (파일 불러오기·붙여넣기). 모든 문항 탭이 같이 쓰고, 변환된 글을 이 브라우저에 작성 내용과 함께 저장한다. 파일 자체는 저장하지 않는다. */
export function ExperiencesBox({ value, fileName, onChange }: Props) {
  const [note, setNote] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <ClipboardList className="h-4 w-4 text-brand" />
          정리해 둔 경험 목록이 있으면 파일로 첨부해 주세요
          <span className="font-normal text-ink-muted">(선택)</span>
        </p>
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
          {converting ? "불러오는 중" : "파일 불러오기"}
        </Button>
      </div>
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
      <span className="text-xs text-ink-muted">엑셀(.xlsx)·CSV·노션 마크다운(.md)·텍스트·워드·PDF, 2MB까지. 불러온 내용은 아래 칸에서 고칠 수 있어요.</span>
      <textarea
        value={value}
        onChange={(e) => onChange(tidyExperiences(e.target.value))}
        rows={3}
        aria-label="내 경험 목록"
        placeholder={"파일 대신 엑셀·시트에서 경험 표를 복사해 붙여 넣거나, 한 줄에 하나씩 적어도 돼요.\n예) 2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획\n이름·학번·연락처는 빼고 넣어 주세요."}
        className="text-wrap-ko max-h-60 min-h-[84px] w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand"
      />
      <div className="flex flex-wrap items-start justify-between gap-2">
        {note ? <span className="text-wrap-ko text-xs text-check">{note}</span> : <span />}
        <span className="shrink-0 text-xs tabular-nums text-ink-muted">{value.length.toLocaleString()} / {EXPERIENCES_MAX.toLocaleString()}자</span>
      </div>
      <span className="text-xs text-ink-muted">모든 문항이 이 목록을 같이 써요. 목록은 초안과 함께 이 브라우저에만 저장돼요(파일 자체는 저장하지 않아요).</span>
    </div>
  );
}
