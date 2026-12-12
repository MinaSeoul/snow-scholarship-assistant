import { Check, LoaderCircle, Minus, Search } from "lucide-react";
import type { ReactNode } from "react";
import { feedbackApi, type FitCriterion, type FitResponse } from "@/api/client";
import { DetailCard, DetailItem, ITEM_TEXT } from "@/components/common/DetailParts";
import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Level = "enough" | "partial" | "lacking" | "unverified";

/** 서버 응답에서 기본값이 있는 필드(배열 등)를 항상 채운 모양. 생성된 타입은 이 필드들을 선택 사항으로 표시한다. */
export type FitResult = Omit<FitResponse, "criteria"> & {
  criteria: (Omit<FitCriterion, "evidence"> & { evidence: NonNullable<FitCriterion["evidence"]> })[];
};

export function toFitResult(res: FitResponse): FitResult {
  return { ...res, criteria: (res.criteria ?? []).map((c) => ({ ...c, evidence: c.evidence ?? [] })) };
}

// 공고 상세의 자격 조건 줄과 같은 표시: ✓ 초록(충족) · ? 보라(보강) · – 회색(참고).
// 「부족」은 능력이 없다는 뜻이 아니라 내 자료에 아직 없다는 뜻이라 ✕ 빨강 대신 중립 표시를 쓴다
const LEVEL: Record<Level, { label: string; icon: ReactNode; iconClassName: string }> = {
  enough: { label: "잘 받쳐 줘요", icon: <Check className="h-5 w-5" strokeWidth={2.75} />, iconClassName: "text-eligible" },
  partial: { label: "조금 더 구체적으로", icon: "?", iconClassName: "text-primary" },
  lacking: { label: "내 자료에 아직 없어요", icon: <Minus className="h-5 w-5" strokeWidth={2.75} />, iconClassName: "text-slate-500" },
  unverified: { label: "근거를 확인하지 못했어요", icon: <Minus className="h-5 w-5" strokeWidth={2.75} />, iconClassName: "text-slate-500" },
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
  /** 결과를 펼쳐 보이는지 (「접기」로 접어도 결과는 남는다) */
  open: boolean;
  /** 지금 자료로 이미 받은 결과가 있어서 다시 비교할 필요가 없다 */
  upToDate: boolean;
  /** 예전 결과가 있지만 그 뒤로 자료가 바뀌었다 */
  changed: boolean;
  onRun: () => void;
  onToggle: () => void;
};

/** 「내 자료가 이 공고에 얼마나 맞는지 보기」: 공고의 평가 요소마다 내 마스터 자소서·경험이 받쳐 주는지 보여 준다.
 *  글을 쓰지 않고, 점수나 합격 가능성을 말하지 않는다. 결과는 저장하지 않는다. */
export function FitCard(props: Props) {
  const { result } = props;
  if (props.aiPolicy) return null; // 초안 만들기 카드가 같은 이유를 안내한다

  const canToggle = !!result && !props.busy;

  return (
    <section aria-label="공고 평가 기준과 비교" className={cn("flex flex-col gap-3", props.embedded ? "border-t border-line pt-4" : "rounded-xl border border-line bg-white p-4")}>
      {/* 제목은 왼쪽, 버튼(과 결과 닫기)은 오른쪽 끝. 위 「이 공고에서만 더할 경험」과 같은 소제목 크기 */}
      {/* 결과가 있으면 제목 줄 어디를 눌러도 펼치고 접는다(「다시 비교」 버튼만 따로). 키보드는 오른쪽 「펼치기」 버튼으로 */}
      <div
        onClick={canToggle ? props.onToggle : undefined}
        className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2", canToggle && "-mx-2 cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-purple-50")}
      >
        <h3 className={`flex items-center gap-2 ${SECTION_TITLE}`}>
          <Search className="h-5 w-5 text-brand" />
          공고 평가 기준과 비교
          <span className="text-sm font-normal text-ink-muted">(선택)</span>
        </h3>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {props.noMaterials && <span className="text-xs text-ink-muted">쓸 재료가 없어요. 마스터 자소서나 경험을 먼저 채워 주세요.</span>}
          <Button className="h-8 px-3.5 text-[13px]" variant="outline" onClick={(e) => { e.stopPropagation(); props.onRun(); }} disabled={props.busy || props.noMaterials || props.upToDate} title={props.upToDate ? "자료가 그대로라서 다시 비교하지 않아도 돼요. 경험 목록이나 마스터 자소서를 바꾸면 다시 비교할 수 있어요." : undefined}>
            {props.busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            {props.busy ? "비교하는 중 (10초 안팎)" : result || props.changed ? "다시 비교" : "비교해 보기"}
          </Button>
          {canToggle && (
            <button
              type="button"
              aria-expanded={props.open}
              className="w-10 shrink-0 rounded text-right text-xs font-bold text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
            >
              {props.open ? "접기" : "펼치기"}
            </button>
          )}
        </div>
      </div>
      {props.error && <p className="text-wrap-ko text-[13px] text-ineligible" role="alert">{props.error}</p>}
      {props.changed && !result && <p className="text-wrap-ko text-sm text-slate-500">자료가 바뀌어서 이전 비교 결과는 가렸어요. 「다시 비교」를 눌러 새로 받아 보세요.</p>}

      {result && props.open && (
        <div className="flex flex-col gap-3" aria-live="polite">
          {result.blocked ? (
            <p className={cn(ITEM_TEXT, "text-ink")}>{result.reason}</p>
          ) : (
            <>
              {result.overall && <p className={cn(ITEM_TEXT, "text-[15px] leading-7 text-ink")}>{result.overall}</p>}
              <p className="text-wrap-ko text-sm text-slate-500">내 자료만 보고 읽은 결과예요. 합격 가능성이 아니에요.</p>
              {/* 공고 상세의 자격 조건처럼 한 카드 안에 줄마다 평가 요소 하나: 아이콘 · 이름 │ 충족 수준, 아래에 이유·근거·보강 질문 */}
              <DetailCard>
                <ul className="divide-y divide-slate-100">
                  {result.criteria.map((c) => {
                    const level = LEVEL[levelOf(c.level)];
                    return (
                      <DetailItem key={c.name} icon={level.icon} iconClassName={level.iconClassName} title={c.name} aside={<span className="text-sm font-bold text-slate-600">{level.label}</span>}>
                        {c.why && <p className={cn(ITEM_TEXT, "mt-0.5")}>{c.why}</p>}
                        {c.evidence.slice(0, 2).map((e, j) => (
                          <p key={j} className={cn(ITEM_TEXT, "mt-1.5 border-l-2 border-brand-line pl-3")}><b className="text-ink">{e.label}</b> · “{e.quote}”</p>
                        ))}
                        {c.ask && <p className={cn(ITEM_TEXT, "mt-1.5 text-ink")}><b>더하면 좋은 내용</b> · {c.ask}</p>}
                      </DetailItem>
                    );
                  })}
                </ul>
              </DetailCard>
            </>
          )}
        </div>
      )}
    </section>
  );
}
