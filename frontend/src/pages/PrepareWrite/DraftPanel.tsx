import { AlertTriangle, Check, FilePlus2, FileText, LoaderCircle, Sparkles, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { feedbackApi, type EssayDraftParagraph, type EssayDraftResponse } from "@/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EXPERIENCES_MAX, errorText, tidyExperiences } from "@/pages/Prepare/writing";

export type MasterChoice = { id: string; title: string };

/** 서버 응답에서 기본값이 있는 필드(배열 등)를 항상 채운 모양. 생성된 타입은 이 필드들을 선택 사항으로 표시한다. */
export type DraftResult = Omit<EssayDraftResponse, "paragraphs" | "unfilled"> & {
  paragraphs: (Omit<EssayDraftParagraph, "unverified_numbers"> & { unverified_numbers: string[] })[];
  unfilled: NonNullable<EssayDraftResponse["unfilled"]>;
};

export function toDraftResult(res: EssayDraftResponse): DraftResult {
  return {
    ...res,
    paragraphs: (res.paragraphs ?? []).map((p) => ({ ...p, unverified_numbers: p.unverified_numbers ?? [] })),
    unfilled: res.unfilled ?? [],
  };
}

type Props = {
  essayTitle: string;
  /** 공고 원문의 AI 활용 규정. 있으면 초안 만들기를 쓰지 않는다 */
  aiPolicy: string | null;
  /** 이 공고에 문항이 있는지 (없으면 서버가 초안을 쓰지 않는다) */
  hasEssay: boolean;
  /** 프로필에 써 둔 마스터 자소서 항목 (쓴 것만) */
  masters: MasterChoice[];
  masterOff: string[];
  onToggleMaster: (id: string) => void;
  /** 소재 찾기에 쓰는 경험 목록(프로필 이력 + 이 공고에서 더한 경험)의 글자 수와, 4,000자를 넘어 잘렸는지 */
  composedChars: number;
  truncated: boolean;
  /** 프로필에 올려 둔 이력 자료 중 이 공고에서 쓰는 개수 */
  profileFilesUsed: number;
  /** 이 공고에서만 더한 경험 (파일 불러오기·붙여넣기). 마스터 자소서 없이 이 파일만으로도 초안을 만들 수 있다 */
  extraText: string;
  extraFileName: string | null;
  onExtraChange: (value: string, fileName?: string | null) => void;
  memo: string;
  onMemo: (memo: string) => void;
  generating: boolean;
  error: string | null;
  result: DraftResult | null;
  onGenerate: () => void;
  /** 소재 찾기에서 정리한 소재·구성을 초안에 반영하는 중이면 true */
  planUsed?: boolean;
  /** 소재 찾기(대화) 탭으로 간다. 분량을 못 채웠을 때 경험을 더 끌어내는 바로가기에 쓴다 */
  onOpenCoach?: () => void;
  onInsert: (text: string) => void; // 초안 편집기 맨 뒤에 붙인다
  onClose: () => void;
};

const STATUS: Record<EssayDraftParagraph["status"], { label: string; style: string; hint: string | null }> = {
  ok: { label: "인용 확인됨", style: "bg-eligible-soft text-eligible", hint: null },
  check_numbers: { label: "숫자 확인", style: "bg-check-soft text-check", hint: "글 속 숫자·날짜가 근거와 다를 수 있어요. 내 자료와 맞는지 확인해 주세요." },
  no_source: { label: "근거 없음", style: "bg-ineligible-soft text-ineligible", hint: "내 자료에서 근거를 찾지 못한 문단이에요. 사실이 아니면 빼거나 고쳐 주세요." },
};

/** 「내 자료로 초안 만들기」: 마스터 자소서와 경험 목록(내가 쓴 내용)만 재료로 AI가 초안을 쓰고, 문단마다 근거를 보여 준다.
 *  초안은 서버에 저장되지 않는다. 읽고 고쳐 쓸 문단만 초안에 넣는다. */
export function DraftPanel(props: Props) {
  const [inserted, setInserted] = useState<Record<string, number[]>>({});
  const { result } = props;
  const used = props.masters.filter((m) => !props.masterOff.includes(m.id));
  const hasExperiences = props.composedChars > 0;
  const noMaterials = used.length === 0 && !hasExperiences;
  const fileOnly = used.length === 0 && props.profileFilesUsed === 0;
  const fileRef = useRef<HTMLInputElement>(null);
  const [converting, setConverting] = useState(false);
  const [fileNote, setFileNote] = useState<string | null>(null);

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setConverting(true);
    setFileNote(null);
    try {
      const res = await feedbackApi.convertExperiences(file);
      props.onExtraChange(tidyExperiences(res.text), file.name);
      setFileNote(`${res.truncated ? `${EXPERIENCES_MAX.toLocaleString()}자를 넘어 뒷부분은 잘렸어요. ` : ""}불러온 내용을 아래에서 확인하고, 이름·학번·연락처가 있으면 지워 주세요.`);
    } catch (e) {
      setFileNote(errorText(e, "파일을 읽지 못했어요. 표를 복사해 아래 칸에 붙여 넣어 주세요."));
    } finally {
      setConverting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const key = result?.request_id ?? "";
  const done = inserted[key] ?? [];

  if (props.aiPolicy) {
    return (
      <div className="text-wrap-ko rounded-xl border border-check-line bg-check-soft px-4 py-3 text-[13px] leading-6 text-check">
        <p className="flex items-center gap-1.5 font-bold"><AlertTriangle className="h-4 w-4" />이 공고는 AI 활용 규정이 있어서 초안 만들기를 쓸 수 없어요</p>
        <p className="mt-1">직접 써 주세요. 소재 찾기·점검도 규정에 어긋나지 않는지 공고 원문을 확인하세요. (공고 원문: {props.aiPolicy})</p>
      </div>
    );
  }

  const insert = (index: number, text: string) => {
    props.onInsert(text);
    setInserted((prev) => ({ ...prev, [key]: [...(prev[key] ?? []), index] }));
  };

  return (
    <section aria-label="내 자료로 초안 만들기" className="flex flex-col gap-3 rounded-2xl border border-brand-line bg-brand-soft/30 p-4">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-sm font-extrabold text-ink"><Sparkles className="h-4 w-4 text-brand" />내 자료로 초안 만들기 <span className="text-xs font-normal text-ink-muted">(선택)</span></p>
        <p className="text-wrap-ko text-xs leading-5 text-ink-sub">
          프로필의 마스터 자소서와 경험 목록에 <b>내가 쓴 내용만</b> 재료로 {props.essayTitle}의 초안을 써 줘요. 없는 경험은 지어내지 않고, 문단마다 어느 자료에서 가져왔는지 근거를 보여 줘요. 꼭 직접 읽고 고쳐서 쓰세요.
        </p>
      </div>

      {/* 재료: 프로필의 마스터 자소서(이 공고에서 뺄 수 있음) + 경험 목록 */}
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-white px-3.5 py-3">
        <p className="text-[13px] font-bold text-ink">쓸 재료</p>
        {props.masters.length === 0 ? (
          <p className="text-wrap-ko text-xs leading-5 text-ink-sub">프로필에 쓴 마스터 자소서가 아직 없어요. <Link to="/profile" className="font-semibold text-brand hover:underline">프로필에서 쓰기</Link></p>
        ) : (
          <>
            <p className="text-xs text-ink-sub">체크를 풀면 이 공고에서만 빠져요. 프로필의 원본은 그대로예요.</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {props.masters.map((m) => (
                <li key={m.id}>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[13px] text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-brand" checked={!props.masterOff.includes(m.id)} onChange={() => props.onToggleMaster(m.id)} />
                    {m.title}
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="text-xs text-ink-sub">
          경험 목록: {hasExperiences ? `프로필 이력 ${props.profileFilesUsed}개${props.extraText.trim() ? "와 이 공고에서 더한 경험" : ""}을 써요. (${props.composedChars.toLocaleString()}자)` : "아직 없어요."}
        </p>
        {fileOnly && (
          <p className="text-wrap-ko rounded-lg bg-brand-soft/50 px-3 py-2 text-xs leading-5 text-ink-sub">
            <b className="text-ink">마스터 자소서 없이 이력 파일만으로도 초안을 만들 수 있어요.</b> 아래에서 활동·경험을 정리한 파일(엑셀·CSV·마크다운·텍스트·워드·PDF)을 불러오거나 표를 붙여 넣으세요. 이 공고에서만 쓰고 프로필에는 저장되지 않아요.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.tsv,.md,.txt,.docx,.pdf,.hwp,.hwpx" className="hidden" onChange={(e) => void loadFile(e.target.files?.[0])} />
          <Button type="button" size="sm" variant="outline" disabled={converting} onClick={() => fileRef.current?.click()}>
            {converting ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {converting ? "정리하는 중" : "이력 파일 불러오기"}
          </Button>
          {props.extraFileName && props.extraText.trim() && (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-brand-line bg-brand-soft/50 px-2.5 py-1 text-xs font-semibold text-brand">
              <FileText className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{props.extraFileName}</span>
              <button type="button" aria-label="불러온 파일 내용 지우기" onClick={() => { props.onExtraChange("", null); setFileNote(null); }} className="shrink-0 text-ink-muted hover:text-ineligible"><X className="h-3.5 w-3.5" /></button>
            </span>
          )}
        </div>
        {fileNote && <p className="text-wrap-ko text-xs leading-5 text-check" role="status">{fileNote}</p>}
        <details className="rounded-lg border border-line px-3 py-2" open={!!props.extraText.trim() && !!props.extraFileName}>
          <summary className="cursor-pointer text-xs font-semibold text-brand">이 공고에서만 쓸 경험 직접 입력·확인{props.extraText.trim() ? ` (${props.extraText.length.toLocaleString()}자)` : ""}</summary>
          <textarea
            value={props.extraText}
            onChange={(e) => props.onExtraChange(tidyExperiences(e.target.value))}
            rows={7}
            aria-label="이 공고에서만 쓸 경험"
            placeholder={"표를 복사해 붙여 넣거나, 한 줄에 경험 하나씩 적어 주세요.\n예) 2025.03~12 | 본당 청년회 | 총무 | 수련회 2회 기획"}
            className="text-wrap-ko mt-2 max-h-[300px] min-h-[140px] w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-brand"
          />
          <p className="mt-1 text-xs text-ink-muted">이름·학번·연락처는 지우고 쓰세요. 파일 자체는 저장하지 않고, 이 내용은 이 브라우저에만 저장돼요.</p>
        </details>
        {props.truncated && (
          <p className="text-wrap-ko text-xs leading-5 text-check">합친 경험이 {EXPERIENCES_MAX.toLocaleString()}자를 넘어서 뒷부분은 초안에 쓰이지 않아요. 덜 중요한 자료나 줄을 빼 주세요.</p>
        )}
        <label className="flex flex-col gap-1 text-xs text-ink-sub">
          이번 초안에서 강조하고 싶은 점 (선택, 300자)
          <input
            value={props.memo}
            onChange={(e) => props.onMemo(e.target.value.slice(0, 300))}
            placeholder="예: 청년회 수련회 경험을 중심으로"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[13px] text-ink outline-none focus:border-brand"
          />
        </label>
      </div>

      {props.planUsed && (
        <p className="text-wrap-ko text-xs leading-5 text-ink-sub">소재 찾기에서 정리한 소재와 글의 구성을 이 초안에 반영해요. 반영하지 않으려면 편집기 아래의 체크를 풀어 주세요.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={props.onGenerate} disabled={props.generating || noMaterials || !props.hasEssay}>
          {props.generating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {props.generating ? "초안을 쓰고 있어요 (10초 안팎)" : result ? "다시 만들기" : "초안 만들기"}
        </Button>
        {!props.hasEssay && <span className="text-xs text-ink-muted">이 공고는 문항을 찾지 못해서 초안을 만들 수 없어요.</span>}
        {props.hasEssay && noMaterials && <span className="text-xs text-ink-muted">쓸 재료가 없어요. 마스터 자소서나 경험을 먼저 채워 주세요.</span>}
        {result && !props.generating && (
          <button type="button" onClick={props.onClose} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-ink-sub hover:text-ink"><X className="h-3.5 w-3.5" />결과 닫기</button>
        )}
      </div>
      {props.error && <p className="text-wrap-ko text-[13px] text-ineligible" role="alert">{props.error}</p>}

      {result && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <p className="text-wrap-ko flex items-start gap-1.5 rounded-lg bg-check-soft px-3 py-2 text-xs leading-5 text-check"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{result.notice}</p>

          {result.blocked ? (
            <p className="text-wrap-ko text-[13px] text-ink">{result.reason}</p>
          ) : (
            <>
              {result.paragraphs.length === 0 && <p className="text-wrap-ko rounded-lg bg-white px-3 py-2.5 text-[13px] leading-6 text-ink-sub">내 자료만으로는 이 문항을 쓸 수 있는 내용이 부족해서 초안을 쓰지 않았어요. 아래 빈 곳을 채워 보세요.</p>}
              <ol className="flex flex-col gap-2.5">
                {result.paragraphs.map((p, i) => {
                  const st = STATUS[p.status];
                  const was = done.includes(i);
                  return (
                    <li key={i} className="rounded-xl border border-line bg-white px-3.5 py-3">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{i + 1}</span>
                        {p.shows && <span className="text-xs font-semibold text-ink-sub">보여 주는 것: {p.shows}</span>}
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", st.style)}>{st.label}</span>
                      </div>
                      <p className="text-wrap-ko whitespace-pre-wrap text-sm leading-7 text-ink">{p.text}</p>
                      {st.hint && <p className="text-wrap-ko mt-1 text-xs leading-5 text-ink-sub">{st.hint}{p.unverified_numbers.length > 0 && ` (확인할 숫자: ${p.unverified_numbers.join(", ")})`}</p>}
                      {p.sources.length > 0 && (
                        <details className="mt-1.5">
                          <summary className="cursor-pointer text-xs font-semibold text-brand">근거 {p.sources.length}개 보기</summary>
                          <ul className="mt-1.5 flex flex-col gap-1.5">
                            {p.sources.map((s, j) => (
                              <li key={j} className="text-wrap-ko border-l-2 border-brand-line pl-2.5 text-xs leading-5 text-ink-sub"><b className="text-ink">{s.label}</b> · “{s.quote}”</li>
                            ))}
                          </ul>
                        </details>
                      )}
                      <div className="mt-2">
                        <Button size="sm" variant="outline" disabled={was} onClick={() => insert(i, p.text)}>
                          {was ? <Check className="h-3.5 w-3.5" /> : <FilePlus2 className="h-3.5 w-3.5" />}{was ? "초안에 넣었어요" : "이 문단 초안에 넣기"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {result.paragraphs.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => insert(-1, result.text)} disabled={done.includes(-1)}>
                    {done.includes(-1) ? <Check className="h-3.5 w-3.5" /> : <FilePlus2 className="h-3.5 w-3.5" />}{done.includes(-1) ? "전체를 넣었어요" : "전체를 초안에 넣기"}
                  </Button>
                  <span className="text-xs text-ink-muted">초안 맨 뒤에 붙고, 넣은 뒤 직접 고쳐 쓰면 돼요.</span>
                </div>
              )}

              {result.count && (
                <p className="text-xs tabular-nums text-ink-sub">
                  이 초안 {result.count.chars_with_spaces.toLocaleString()}자(공백 포함){result.count.limit ? ` · 분량 ${result.count.limit}` : ""}
                  {result.retried ? " · 분량을 맞추려고 한 번 다시 썼어요" : ""}
                </p>
              )}
              {result.count?.limit_source === "기본 목표" && (
                <p className="text-wrap-ko text-xs leading-5 text-ink-sub">이 문항은 공고에 분량이 없어 기본 목표({result.count.limit})로 썼어요. 양식에 분량이 있다면 「글자수 변경」에 넣어 다시 받아 보세요.</p>
              )}
              {result.count?.limit_source === "합계 배분" && (
                <p className="text-wrap-ko text-xs leading-5 text-ink-sub">공고는 전체 분량만 정해 두어 문항 수로 나눈 분량({result.count.limit})으로 썼어요.</p>
              )}
              {result.length_note && <p className="text-wrap-ko text-xs font-semibold leading-5 text-check">{result.length_note}</p>}
              {result.count?.limit_status === "under" && props.onOpenCoach && (
                <button type="button" onClick={props.onOpenCoach} className="self-start text-xs font-bold text-brand underline underline-offset-2">
                  소재 찾기로 경험 더 끌어내기
                </button>
              )}

              {result.unfilled.length > 0 && (
                <div className="rounded-xl border border-dashed border-line bg-white px-3.5 py-3">
                  <p className="text-[13px] font-bold text-ink">내 자료에 없어서 쓰지 못한 부분</p>
                  <ul className="mt-1.5 flex flex-col gap-1.5">
                    {result.unfilled.map((u, i) => (
                      <li key={i} className="text-wrap-ko text-xs leading-5 text-ink-sub"><b className="text-ink">{u.topic}</b>{u.ask && <> · {u.ask}</>}</li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-xs text-ink-muted">오른쪽 소재 찾기에서 이 부분의 경험을 떠올려 보고, 프로필 자료에 더하면 다음 초안에 반영돼요.</p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
