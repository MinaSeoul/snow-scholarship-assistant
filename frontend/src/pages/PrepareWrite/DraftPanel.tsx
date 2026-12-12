import { AlertTriangle, Check, FilePlus2, LoaderCircle, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type EssayDraftParagraph, type EssayDraftResponse } from "@/api/client";
import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EXPERIENCES_MAX } from "@/pages/Prepare/writing";

/** 소재 찾기 정리에서 소재 줄만 뽑아 보여 준다 (「- 문항 N (제목): 소재」의 머리를 떼고, 구성 단계 줄은 넘긴다) */
function planLines(text: string): string[] {
  const lines = text.split("\n").map((l) => l.replace(/^\s*[-•]\s*(문항\s*\d+\s*(\([^)]*\))?\s*:\s*)?/, "").trim()).filter(Boolean);
  return lines.slice(0, 6);
}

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
  saving: boolean;
  onSave: () => void;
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
  /** 이 공고에서 쓰는 프로필 이력 파일 이름 */
  profileFileNames: string[];
  /** 이 공고에서만 더한 경험 (「내 경험 목록」에서 입력). 마스터 자소서 없이 이것만으로도 초안을 만들 수 있다 */
  extraText: string;
  /** 소재 찾기에서 정리한 소재·구성 또는 전체에서 나눈 소재. 있으면 초안의 중심 소재로 쓰인다 */
  planText?: string | null;
  generating: boolean;
  error: string | null;
  result: DraftResult | null;
  onGenerate: () => void;
  /** 소재 찾기에서 정리한 소재·구성을 초안에 반영하는 중이면 true */
  planUsed?: boolean;
  /** 받은 초안을 만들 때와 분량이 달라졌으면 true (다시 받기 안내) */
  limitChanged?: boolean;
  /** 공고에 분량이 없을 때만: 학생이 정한 분량(초안 받기 전에 입력) */
  limitOverride?: string | null;
  onLimitChange?: (value: string) => void;
  /** 소재 찾기(대화) 탭으로 간다. 분량을 못 채웠을 때 경험을 더 끌어내는 바로가기에 쓴다 */
  onOpenCoach?: () => void;
  onInsert: (text: string) => void; // 초안 편집기 맨 뒤에 붙인다
  onClose: () => void;
};

/** 선택된 소재 목록: 줄마다 초록 체크 */
function SelectedList({ rows, more = 0 }: { rows: string[]; more?: number }) {
  return (
    <ul className="flex flex-col gap-1">
      {rows.map((line, i) => (
        <li key={i} className="text-wrap-ko flex items-start gap-2 text-sm leading-6 text-ink"><Check className="mt-1 h-4 w-4 shrink-0 text-eligible" strokeWidth={2.75} />{line}</li>
      ))}
      {more > 0 && <li className="pl-6 text-sm text-slate-500">외 {more}줄</li>}
    </ul>
  );
}

const STATUS: Record<EssayDraftParagraph["status"], { label: string; style: string; hint: string | null }> = {
  ok: { label: "인용 확인됨", style: "bg-eligible-soft text-eligible", hint: null },
  check_numbers: { label: "숫자 확인", style: "border bg-white text-primary", hint: "글 속 숫자·날짜가 근거와 다를 수 있어요. 내 자료와 맞는지 확인해 주세요." },
  no_source: { label: "근거 없음", style: "bg-ineligible-soft text-ineligible", hint: "내 자료에서 근거를 찾지 못한 문단이에요. 사실이 아니면 빼거나 고쳐 주세요." },
};

/** 「내 자료로 초안 만들기」: 마스터 자소서와 경험 목록(내가 쓴 내용)만 재료로 AI가 초안을 쓰고, 문단마다 근거를 보여 준다.
 *  초안은 서버에 저장되지 않는다. 읽고 고쳐 쓸 문단만 초안에 넣는다. */
export function DraftPanel(props: Props) {
  const [inserted, setInserted] = useState<Record<string, number[]>>({});
  const { result } = props;
  const used = props.masters.filter((m) => !props.masterOff.includes(m.id));
  const hasExperiences = props.composedChars > 0;
  // 경험 목록에서 고른 것: 프로필 이력 파일 이름과, 이 공고에서 더한 경험의 줄 (앞의 5줄만)
  const extraLines = props.extraText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const experienceRows = [...props.profileFileNames.map((n) => `프로필 이력: ${n}`), ...extraLines.slice(0, 5).map((l) => (l.length > 60 ? `${l.slice(0, 60)}…` : l))];
  const experienceMore = Math.max(extraLines.length - 5, 0);
  const noMaterials = used.length === 0 && !hasExperiences;
  const key = result?.request_id ?? "";
  const done = inserted[key] ?? [];

  if (props.aiPolicy) {
    return (
      <div className="text-wrap-ko rounded-xl border bg-white px-4 py-3 text-[13px] leading-6 text-primary">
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
    <section aria-label="내 자료로 초안 만들기" className="flex flex-col gap-3 rounded-xl border bg-white px-4 py-5 sm:px-5">
      <div className="flex flex-col gap-1">
        <h3 className={`flex items-center gap-2 ${SECTION_TITLE}`}><Sparkles className="h-5 w-5 text-brand" />내 자료로 초안 만들기 <span className="text-sm font-normal text-ink-muted">(선택)</span></h3>
      </div>

      {/* 재료: 프로필의 마스터 자소서(이 공고에서 뺄 수 있음) + 경험 목록 */}
      <div className="flex flex-col gap-4 rounded-xl border bg-white px-4 py-4">
        <p className="text-[15px] font-bold text-slate-900">선택된 소재 <span className="text-sm font-normal text-slate-500">· 이 소재로 초안을 만들어요</span></p>

        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-bold text-slate-600">마스터 자소서</p>
          {props.masters.length === 0 ? (
            <p className="text-wrap-ko text-sm text-slate-500">프로필에 쓴 마스터 자소서가 아직 없어요. <Link to="/profile" className="font-semibold text-brand hover:underline">프로필에서 쓰기</Link></p>
          ) : (
            <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
              {props.masters.map((m) => (
                <li key={m.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-brand" checked={!props.masterOff.includes(m.id)} onChange={() => props.onToggleMaster(m.id)} />
                    {m.title}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-bold text-slate-600">내 경험 목록</p>
          {experienceRows.length === 0 ? (
            <p className="text-sm text-slate-500">선택된 경험이 아직 없어요. 위 「내 경험 목록」에서 더해 주세요.</p>
          ) : (
            <SelectedList rows={experienceRows} more={experienceMore} />
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-bold text-slate-600">소재 찾기에서 고른 소재{props.planText && !props.planUsed ? " · 이번 초안에는 쓰지 않아요" : ""}</p>
          {props.planText ? (
            <SelectedList rows={planLines(props.planText)} />
          ) : (
            <p className="text-sm text-slate-500">아직 없어요. 오른쪽 아래 「AI와 지원서 소재 찾기」로 소재를 고르면 여기에 나와요.</p>
          )}
        </div>
        {props.truncated && (
          <p className="text-wrap-ko text-xs leading-5 text-primary">합친 경험이 {EXPERIENCES_MAX.toLocaleString()}자를 넘어서 뒷부분은 초안에 쓰이지 않아요. 덜 중요한 자료나 줄을 빼 주세요.</p>
        )}
      </div>

      {props.planUsed && (
        <p className="text-wrap-ko text-xs leading-5 text-ink-sub">소재 찾기에서 정리한 소재·구성을 반영해요.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!props.hasEssay && <span className="text-xs text-ink-muted">이 공고는 문항을 찾지 못해서 초안을 만들 수 없어요.</span>}
        {props.hasEssay && noMaterials && <span className="text-xs text-ink-muted">쓸 재료가 없어요. 마스터 자소서나 경험을 먼저 채워 주세요.</span>}
        {result && !props.generating && (
          <button type="button" onClick={props.onClose} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-sub hover:text-ink"><X className="h-3.5 w-3.5" />결과 닫기</button>
        )}
        <Button className="ml-auto h-8 px-3.5 text-[13px]" onClick={props.onGenerate} disabled={props.generating || noMaterials || !props.hasEssay}>
          {props.generating && <LoaderCircle className="h-4 w-4 animate-spin" />}
          {props.generating ? "초안을 쓰고 있어요 (10초 안팎)" : result ? "다시 만들기" : "초안 만들기"}
        </Button>
      </div>
      {props.error && <p className="text-wrap-ko text-[13px] text-ineligible" role="alert">{props.error}</p>}

      {result && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <p className="text-wrap-ko flex items-start gap-1.5 rounded-lg border bg-white px-3 py-2 text-xs leading-5 text-primary"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{result.notice}</p>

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
                        <Button className="h-8 px-3.5 text-[13px]" variant="outline" disabled={was} onClick={() => insert(i, p.text)}>
                          {was ? <Check className="h-3.5 w-3.5" /> : <FilePlus2 className="h-3.5 w-3.5" />}{was ? "초안에 넣었어요" : "이 문단 초안에 넣기"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {result.paragraphs.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button className="h-8 px-3.5 text-[13px]" onClick={() => insert(-1, result.text)} disabled={done.includes(-1)}>
                    {done.includes(-1) ? <Check className="h-3.5 w-3.5" /> : <FilePlus2 className="h-3.5 w-3.5" />}{done.includes(-1) ? "전체를 넣었어요" : "전체를 초안에 넣기"}
                  </Button>
                  <span className="text-xs text-ink-muted">초안 맨 뒤에 붙고, 넣은 뒤 직접 고쳐 쓰면 돼요.</span>
                </div>
              )}

              {result.count && (
                <p className="text-xs tabular-nums text-ink-sub">
                  이 초안 {result.count.chars_with_spaces.toLocaleString()}자{result.count.limit ? ` · 분량 ${result.count.limit}` : ""}
                  {result.retried ? " · 분량을 맞추려고 한 번 다시 썼어요" : ""}
                </p>
              )}
              {result.count?.limit_source === "기본 목표" && (
                <p className="text-wrap-ko text-xs leading-5 text-ink-sub">이 문항은 공고에 분량이 없어 기본 목표({result.count.limit})로 썼어요. 양식에 분량이 있다면 위 「분량」에 적고 다시 받아 보세요.</p>
              )}
              {result.count?.limit_source === "합계 배분" && (
                <p className="text-wrap-ko text-xs leading-5 text-ink-sub">공고는 전체 분량만 정해 두어 문항 수로 나눈 분량({result.count.limit})으로 썼어요.</p>
              )}
              {result.length_note && <p className="text-wrap-ko text-xs font-semibold leading-5 text-primary">{result.length_note}</p>}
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
                </div>
              )}
            </>
          )}
        </div>
      )}

    </section>
  );
}
