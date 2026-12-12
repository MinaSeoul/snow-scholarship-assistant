import { AlertTriangle, ChevronDown, LoaderCircle, Search, X } from "lucide-react";
import { feedbackApi, type FitCriterion, type FitResponse } from "@/api/client";
import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { Button } from "@/components/ui/button";
import { ToolbarButton } from "./ToolbarButton";
import { cn } from "@/lib/utils";

type Level = "enough" | "partial" | "lacking" | "unverified";

/** 서버 응답에서 기본값이 있는 필드(배열 등)를 항상 채운 모양. 생성된 타입은 이 필드들을 선택 사항으로 표시한다. */
export type FitResult = Omit<FitResponse, "criteria"> & {
  criteria: (Omit<FitCriterion, "evidence"> & { evidence: NonNullable<FitCriterion["evidence"]> })[];
};

export function toFitResult(res: FitResponse): FitResult {
  return { ...res, criteria: (res.criteria ?? []).map((c) => ({ ...c, evidence: c.evidence ?? [] })) };
}

// 「부족」은 능력이 없다는 뜻이 아니라 내 자료에 아직 없다는 뜻이라 빨간색 대신 중립 색을 쓴다
const LEVEL: Record<Level, { label: string; style: string }> = {
  enough: { label: "잘 받쳐 줘요", style: "border border-eligible-line bg-eligible-soft text-eligible" },
  partial: { label: "조금 더 구체적으로", style: "border border-brand-line bg-purple-50 text-primary" },
  lacking: { label: "내 자료에 아직 없어요", style: "border border-slate-200 bg-slate-100 text-ink-sub" },
  unverified: { label: "근거를 확인하지 못했어요", style: "border border-slate-200 bg-slate-100 text-ink-sub" },
};

function levelOf(value: string): Level {
  return value in LEVEL ? (value as Level) : "unverified";
}

type Props = {
  /** 경험 목록 카드 안에 넣을 때 true (바깥 테두리 없이 구분선만) */
  embedded?: boolean;
  /** 공고 원문의 AI 활용 규정. 있으면 분석을 쓰지 않는다 (초안 만들기와 같은 이유) */
  aiPolicy: string | null;
  noMaterials: boolean;
  busy: boolean;
  error: string | null;
  result: FitResult | null;
  onRun: () => void;
  onClose: () => void;
};

/** 「내 자료가 이 공고에 얼마나 맞는지 보기」: 공고의 평가 요소마다 내 마스터 자소서·경험이 받쳐 주는지 보여 준다.
 *  글을 쓰지 않고, 점수나 합격 가능성을 말하지 않는다. 결과는 저장하지 않는다. */
export function FitCard(props: Props) {
  const { result } = props;
  if (props.aiPolicy) return null; // 초안 만들기 카드가 같은 이유를 안내한다

  return (
    <section aria-label="공고 평가 기준과 비교" className={cn("flex flex-col gap-3", props.embedded ? "border-t border-line pt-4" : "rounded-xl border border-line bg-white p-4")}>
      {/* 제목은 왼쪽, 버튼(과 결과 닫기)은 오른쪽 끝. 위 「이 공고에서만 더할 경험」과 같은 소제목 크기 */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className={`flex items-center gap-2 ${SECTION_TITLE}`}>
          <Search className="h-5 w-5 text-brand" />
          공고 평가 기준과 비교
          <span className="text-sm font-normal text-ink-muted">(선택)</span>
        </h3>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {props.noMaterials && <span className="text-xs text-ink-muted">쓸 재료가 없어요. 마스터 자소서나 경험을 먼저 채워 주세요.</span>}
          {result && !props.busy && (
            <ToolbarButton onClick={props.onClose}><X />결과 닫기</ToolbarButton>
          )}
          <Button className="h-8 px-3.5 text-[13px]" variant="outline" onClick={props.onRun} disabled={props.busy || props.noMaterials}>
            {props.busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            {props.busy ? "비교하는 중 (10초 안팎)" : result ? "다시 비교" : "비교해 보기"}
          </Button>
        </div>
      </div>
      {props.error && <p className="text-wrap-ko text-[13px] text-ineligible" role="alert">{props.error}</p>}

      {result && (
        <div className="flex flex-col gap-2.5" aria-live="polite">
          {result.blocked ? (
            <p className="text-wrap-ko text-[13px] text-ink">{result.reason}</p>
          ) : (
            <>
              <p className="text-wrap-ko flex items-start gap-1.5 rounded-lg bg-purple-50 px-3 py-2 text-xs leading-5 text-primary">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                내 자료만 보고 읽은 결과예요. 합격 가능성이 아니에요.
              </p>
              {result.overall && <p className="text-wrap-ko text-[13px] leading-6 text-ink">{result.overall}</p>}
              {/* 요소 이름과 충족 수준만 한 줄로 보여 주고, 이유·근거·보강 질문은 눌러서 펼친다 */}
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {result.criteria.map((c) => {
                  const level = LEVEL[levelOf(c.level)];
                  const hasDetail = !!c.why || c.evidence.length > 0 || !!c.ask;
                  return (
                    <li key={c.name}>
                      <details className="group">
                        <summary className={cn("flex items-center gap-2 px-3.5 py-2.5", hasDetail ? "cursor-pointer hover:bg-purple-50" : "list-none")}>
                          <span className="text-wrap-ko min-w-0 flex-1 text-[13px] font-bold text-ink">{c.name}</span>
                          <span className={cn("shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold", level.style)}>{level.label}</span>
                          {hasDetail && <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" aria-hidden />}
                        </summary>
                        {hasDetail && (
                          <div className="flex flex-col gap-1.5 border-t border-line bg-purple-50/60 px-3.5 py-2.5">
                            {c.why && <p className="text-wrap-ko text-xs leading-5 text-ink-sub">{c.why}</p>}
                            {c.evidence.slice(0, 2).map((e, j) => (
                              <p key={j} className="text-wrap-ko border-l-2 border-brand-line pl-2.5 text-xs leading-5 text-ink-sub"><b className="text-ink">{e.label}</b> · “{e.quote}”</p>
                            ))}
                            {c.ask && <p className="text-wrap-ko text-xs leading-5 text-ink"><b>더하면 좋은 내용</b> · {c.ask}</p>}
                          </div>
                        )}
                      </details>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
